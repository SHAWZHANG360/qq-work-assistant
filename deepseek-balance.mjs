const ENDPOINT = 'https://api.deepseek.com/user/balance';
const MAX_BYTES = 16 * 1024;

function sanitizeBalance(data) {
  if (typeof data?.is_available !== 'boolean' || !Array.isArray(data.balance_infos)) {
    throw new Error('Invalid balance response');
  }
  const seen = new Set();
  const balance_infos = data.balance_infos.map(row => {
    const currency = row?.currency;
    const amount = row?.total_balance;
    if (!['CNY', 'USD'].includes(currency) || seen.has(currency) || typeof amount !== 'string' ||
        amount.length > 40 || !/^-?\d+(?:\.\d+)?$/.test(amount)) {
      throw new Error('Invalid currency balance');
    }
    seen.add(currency);
    return { currency, total_balance: amount };
  });
  return { is_available: data.is_available, balance_infos };
}

export function createBalanceReader({ apiKey, fetchImpl = fetch } = {}) {
  if (typeof apiKey !== 'string' || !/^\S{16,512}$/.test(apiKey)) {
    throw new Error('DeepSeek 密钥尚未正确配置。');
  }
  return async () => {
    try {
      const response = await fetchImpl(ENDPOINT, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(4000),
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      });
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error('Balance request rejected');
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > MAX_BYTES) throw new Error('Balance response too large');
        chunks.push(chunk);
      }
      return sanitizeBalance(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    } catch {
      // A transport or parsing error can contain request headers or raw response text.
      throw Object.assign(new Error('暂时无法查询 DeepSeek 余额。'), { code: 'BALANCE_UNAVAILABLE' });
    }
  };
}
