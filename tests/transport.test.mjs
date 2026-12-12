import test from 'node:test';
import assert from 'node:assert/strict';
import { sendRequest } from '../src/renderer/tools/jos-tester/transport.js';

test('sendRequest 原样转发原始载荷并保留主进程签名快照', async (t) => {
  const previousWindow = globalThis.window;
  const payload = {
    platformId: 'jd-sp-api',
    apiId: 'testApi',
    method: 'POST',
    urlBase: 'https://example.com/rest',
    headerRows: [{ kind: 'token', key: 'X-JOS-Access-Token', value: 't', enabled: true }],
    queryRows: [{ key: 'z', value: 'last', enabled: true }, { key: 'a', value: 'first', enabled: true }],
    contentType: '',
    body: '{}',
    sentAt: 1700000000000
  };
  const requestSnapshot = { url: 'https://example.com/rest?z=last&a=first', sign: 'A'.repeat(32) };
  globalThis.window = {
    toolbox: {
      http: {
        request: async (input) => {
          assert.equal(input, payload);
          return { ok: false, status: 0, ms: 12, error: { message: 'connection refused' }, requestSnapshot };
        }
      }
    }
  };
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });

  const result = await sendRequest(payload);
  assert.equal(result.status, 0);
  assert.deepEqual(result.error, { message: 'connection refused' });
  assert.equal(result.requestSnapshot, requestSnapshot);
});
