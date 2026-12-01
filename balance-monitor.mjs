import fs from 'node:fs';
import path from 'node:path';

const HOUR = 60 * 60_000;
const limits = { CNY: 5, USD: 1 };
const descriptions = {
  unchecked: '尚未查询 DeepSeek 余额。',
  unknown: '暂时无法确认 DeepSeek 余额，稍后会重新查询。',
  healthy: 'DeepSeek 余额可用，高于提醒线。',
  low: 'DeepSeek 余额已到提醒线（人民币 5 元、美元 1 元）。',
  unavailable: 'DeepSeek 已报告余额不足，当前无法用这份余额调用 API。',
};
const blank = () => ({ version: 1, kind: 'unchecked', checkedAt: null, confirmedAt: null, delivery: 'clear', nextPush: 0, nextReply: 0 });
const isTime = value => Number.isSafeInteger(value) && value >= 0;

function classify(response) {
  if (typeof response?.is_available !== 'boolean' || !Array.isArray(response.balance_infos)) return 'unknown';
  const balances = response.balance_infos;
  if (!balances.every(b => typeof b?.currency === 'string' && /^[A-Z]{3}$/.test(b.currency)
      && typeof b.total_balance === 'string' && /^-?\d+(?:\.\d+)?$/.test(b.total_balance) && Number.isFinite(Number(b.total_balance)))) return 'unknown';
  if (!response.is_available) return 'unavailable';
  if (!balances.length || balances.some(b => !Object.hasOwn(limits, b.currency))) return 'unknown';
  // Compare decimal strings without rounding a value just above the threshold down.
  const allLow = balances.every(({ currency, total_balance }) => {
    if (total_balance.startsWith('-')) return true;
    const [whole, fraction = ''] = total_balance.split('.');
    return Number(whole) < limits[currency] || (Number(whole) === limits[currency] && !/[1-9]/.test(fraction));
  });
  return allLow ? 'low' : 'healthy';
}

export function createBalanceMonitor({ dataDir, fetchBalance, notify, now = Date.now }) {
  const file = path.join(dataDir, 'balance-monitor.json');
  let state = blank();
  let storageProblem = false;
  try {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (stored?.version !== 1 || !Object.hasOwn(descriptions, stored.kind)
        || !(stored.checkedAt === null || isTime(stored.checkedAt)) || !(stored.confirmedAt === null || isTime(stored.confirmedAt))
        || !isTime(stored.nextPush) || !isTime(stored.nextReply)
        || !['clear', 'pending', 'sending', 'sent', 'uncertain'].includes(stored.delivery)) throw new Error('invalid state');
    state = stored;
    if (state.delivery === 'sending') state.delivery = 'uncertain';
  } catch (error) {
    // With an unreadable prior receipt, avoid a duplicate until a confirmed recovery.
    if (error.code !== 'ENOENT') { state.delivery = 'uncertain'; storageProblem = true; }
  }
  function save() {
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify(state) + '\n', { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
      storageProblem = false;
      return true;
    } catch { storageProblem = true; return false; }
  }
  function adminStatus() {
    let text = descriptions[state.kind];
    if (state.confirmedAt !== null) text += ' 最近确认 ' + new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(state.confirmedAt) + '（北京时间）。';
    if (storageProblem) text += ' 余额提醒状态暂时无法可靠保存。';
    if (state.delivery === 'uncertain') text += ' 上次提醒送达情况待确认。';
    return text;
  }
  async function attempt(send, passive) {
    if (typeof send !== 'function' || now() < (passive ? state.nextReply : state.nextPush)) return;
    state.delivery = 'sending';
    if (passive) state.nextReply = now() + 10 * 60_000;
    else state.nextPush = now() + 6 * HOUR;
    if (!save()) { state.delivery = 'pending'; return; }
    try {
      const accepted = await send(adminStatus() + ' 请在 DeepSeek 开放平台查看余额。');
      state.delivery = accepted === false ? 'pending' : 'sent';
    } catch { state.delivery = 'pending'; }
    // The durable 'sending' marker prevents another alert on restart if this write fails.
    save();
  }
  async function update(batch) {
    const time = now();
    const interval = state.kind === 'unknown' ? HOUR : 6 * HOUR;
    if (state.checkedAt === null || time < state.checkedAt || time - state.checkedAt >= interval) {
      let kind;
      try { kind = classify(await fetchBalance()); } catch { kind = 'unknown'; }
      state.checkedAt = time;
      state.kind = kind;
      if (kind !== 'unknown') state.confirmedAt = time;
      if (kind === 'healthy') {
        state.delivery = 'clear';
        state.nextPush = state.nextReply = 0;
      } else if ((kind === 'low' || kind === 'unavailable') && state.delivery === 'clear') {
        state.delivery = 'pending';
      }
      save();
    }
    if ((state.kind === 'low' || state.kind === 'unavailable') && state.delivery === 'pending') {
      if (!batch.reply) await attempt(notify, false);
      // An owner message may have arrived while a proactive send was in progress.
      if (batch.reply && state.delivery === 'pending') await attempt(batch.reply, true);
    }
    return adminStatus();
  }
  let active;
  return {
    adminStatus,
    check({ reply } = {}) {
      if (!active) {
        const batch = {};
        active = batch;
        batch.done = Promise.resolve().then(() => update(batch)).finally(() => { active = undefined; });
      }
      if (typeof reply === 'function') active.reply ??= reply;
      return active.done;
    },
  };
}
