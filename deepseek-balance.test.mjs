import test from 'node:test';
import assert from 'node:assert/strict';
import { createBalanceReader } from './deepseek-balance.mjs';

const apiKey = 'test-only-placeholder-key';
const unavailable = { code: 'BALANCE_UNAVAILABLE', message: '暂时无法查询 DeepSeek 余额。' };
const account = { currency: 'CNY', total_balance: '0.001500' };

test('uses one authenticated balance GET and returns only official balance fields', async () => {
  let requests = 0;
  const read = createBalanceReader({ apiKey, fetchImpl: async (url, options) => {
    requests++;
    assert.equal(url, 'https://api.deepseek.com/user/balance');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer ' + apiKey);
    assert.equal(options.body, undefined);
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ is_available: true, private: 'discard', balance_infos: [
      { ...account, topped_up_balance: '3.00', granted_balance: '1.0' },
      { currency: 'USD', total_balance: '-0.005' },
    ] });
  } });
  assert.deepEqual(await read(), { is_available: true, balance_infos: [
    account, { currency: 'USD', total_balance: '-0.005' },
  ] });
  assert.equal(requests, 1);
});

test('keeps unavailable account status even when no balance details exist', async () => {
  const empty = { is_available: false, balance_infos: [] };
  const read = createBalanceReader({ apiKey, fetchImpl: () => Response.json(empty) });
  assert.deepEqual(await read(), empty);
});

test('rejects malformed, duplicate, unknown or oversized balance data', async () => {
  const invalidRows = [[null], [account, account], [{ ...account, currency: 'EUR' }],
    [{ ...account, total_balance: 0 }], [{ ...account, total_balance: 'Infinity' }],
    [{ ...account, total_balance: '1.50\nsecret' }]];
  const invalid = [null, {}, { is_available: 'false', balance_infos: [] },
    ...invalidRows.map(balance_infos => ({ is_available: true, balance_infos }))];
  for (const body of [...invalid.map(x => JSON.stringify(x)), '[',
    JSON.stringify({ is_available: true, balance_infos: [], extra: 'x'.repeat(16384) })]) {
    const read = createBalanceReader({ apiKey, fetchImpl: () => new Response(body) });
    await assert.rejects(read(), unavailable);
  }
});

test('does not expose credentials or treat an HTTP or network error as a low balance', async () => {
  for (const fetchImpl of [() => new Response(apiKey, { status: 401 }),
    () => new Response(apiKey, { status: 402 }), () => { throw new Error(apiKey); }]) {
    await assert.rejects(createBalanceReader({ apiKey, fetchImpl })(), unavailable);
  }
  assert.throws(() => createBalanceReader({ apiKey: 'invalid' }), /密钥/);
});
