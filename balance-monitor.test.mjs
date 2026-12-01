import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBalanceMonitor } from './balance-monitor.mjs';

const HOUR = 3_600_000;
const balance = (amount = '5', currency = 'CNY') => ({ currency, total_balance: amount });
const result = (...entries) => ({ is_available: true, balance_infos: entries });
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'balance-monitor-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const instance = {
    dataDir: dir, time: Date.parse('2026-03-01T04:00:00Z'), calls: 0, messages: [],
    payload: result(balance()), now: () => instance.time,
    fetchBalance: async () => { instance.calls++; return instance.payload; },
    notify: async text => { instance.messages.push(text); },
    start: () => createBalanceMonitor(instance),
  };
  return instance;
}

test('checks immediately and each six hours; alerts once across restart until recovery', async t => {
  const f = fixture(t);
  let m = f.start();
  assert.match(m.adminStatus(), /尚未查询/);
  assert.match(await m.check(), /已到提醒线/);
  assert.equal(f.messages.length, 1);
  assert.match(m.adminStatus(), /最近确认.*12:00/);
  assert.equal(f.calls, 1);
  m = f.start();
  f.time += 6 * HOUR - 1;
  await m.check();
  assert.equal(f.calls, 1);
  f.time++;
  await m.check();
  assert.equal(f.calls, 2);
  assert.equal(f.messages.length, 1);
  f.time += 6 * HOUR;
  f.payload = result(balance('5.000000000000000001'));
  assert.match(await m.check(), /高于提醒线/);
  f.time += 6 * HOUR;
  f.payload = result(balance('5'), balance('1.00', 'USD'));
  assert.match(await m.check(), /已到提醒线/);
  assert.equal(f.messages.length, 2);
});

test('unknown or malformed amounts do not trigger low or reset an existing cycle', async t => {
  const f = fixture(t);
  const m = f.start();
  await m.check();
  f.time += 6 * HOUR;
  for (const bad of [
    result(balance('100', 'EUR'), balance('100', 'CNY')), result(), result(balance('')), result(balance('oops')),
    result(balance(null)), result(balance('0', '__proto__')), { is_available: false, balance_infos: [null] },
    { is_available: 'false', balance_infos: [] }, null,
  ]) {
    f.payload = bad;
    assert.match(await m.check(), /无法确认/);
    assert.match(m.adminStatus(), /最近确认.*12:00/);
    f.time += HOUR;
  }
  f.payload = { is_available: false, balance_infos: [] };
  assert.match(await m.check(), /当前无法/);
  assert.equal(f.messages.length, 1);
  f.time += 6 * HOUR;
  f.payload = result(balance('0.00'), balance('1.01', 'USD'));
  assert.match(await m.check(), /高于提醒线/);
  f.time += 6 * HOUR;
  f.payload = { is_available: false, balance_infos: [balance('0')] };
  assert.match(await m.check(), /当前无法/);
  assert.equal(f.messages.length, 2);
});

test('query errors retry only after an hour, without storing raw values or exposing errors', async t => {
  const f = fixture(t);
  const m = createBalanceMonitor({ ...f, fetchBalance: async () => {
    if (++f.calls === 1) throw new Error('DO-NOT-STORE');
    return result(balance('1543.23'));
  } });
  assert.match(await m.check(), /无法确认/);
  f.time += HOUR - 1;
  await m.check();
  assert.equal(f.calls, 1);
  f.time++;
  assert.match(await m.check(), /高于提醒线/);
  assert.equal(f.calls, 2);
  assert.equal(f.messages.length, 0);
  const persisted = fs.readFileSync(path.join(f.dataDir, 'balance-monitor.json'), 'utf8');
  assert.doesNotMatch(persisted + m.adminStatus(), /1543|DO-NOT-STORE/);
});

test('failed proactive notice can immediately be included in one owner reply using same snapshot', async t => {
  const f = fixture(t);
  f.notify = async () => { f.messages.push('proactive'); return false; };
  const m = f.start();
  await m.check();
  await m.check();
  assert.equal(f.messages.length, 1);
  let replies = 0;
  await m.check({ reply: async () => { replies++; throw new Error('declined'); } });
  await m.check({ reply: async () => { replies++; } });
  assert.equal(replies, 1);
  f.time += 10 * 60_000;
  await m.check({ reply: async () => { replies++; } });
  await f.start().check({ reply: async () => { replies++; } });
  assert.equal(replies, 2);
  assert.equal(f.calls, 1);
  assert.equal(f.messages.length, 1);
});

test('simultaneous checks share one query and prefer the available reply', async t => {
  const f = fixture(t);
  let release, start;
  const fetching = new Promise(resolve => { start = resolve; });
  f.fetchBalance = () => { f.calls++; start(); return new Promise(resolve => { release = resolve; }); };
  const m = f.start();
  const timer = m.check();
  await fetching;
  let replies = 0;
  const owner = m.check({ reply: () => { replies++; } });
  release(result(balance()));
  await Promise.all([timer, owner]);
  assert.equal(replies, 1);
  assert.equal(f.calls, 1);
  assert.equal(f.messages.length, 0);
});

test('owner reply arriving during proactive failure can still deliver the notice', async t => {
  const f = fixture(t);
  let start, done;
  const sending = new Promise(resolve => { start = resolve; });
  f.notify = () => { start(); return new Promise(resolve => { done = resolve; }); };
  const m = f.start();
  const timer = m.check();
  await sending;
  let replies = 0;
  const owner = m.check({ reply: () => { replies++; } });
  done(false);
  await Promise.all([timer, owner]);
  assert.equal(replies, 1);
});

test('an accepted notice with a failed receipt write is not repeated on restart', async t => {
  const f = fixture(t);
  const tmp = path.join(f.dataDir, 'balance-monitor.json.tmp');
  f.notify = () => { f.messages.push('accepted'); fs.mkdirSync(tmp); };
  const m = f.start();
  assert.match(await m.check(), /无法可靠保存/);
  fs.rmdirSync(tmp);
  const restored = f.start();
  assert.match(await restored.check(), /送达情况待确认/);
  f.time += 6 * HOUR;
  await restored.check();
  assert.equal(f.messages.length, 1);
});
