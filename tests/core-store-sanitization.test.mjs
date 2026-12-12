import test from 'node:test';
import assert from 'node:assert/strict';

test('本机历史移除旧 Query，设置和授权凭据不保留自定义参数', async () => {
  const saved = { histories: [], settings: [], credentials: [] };
  globalThis.window = {
    toolbox: {
      state: {
        load: async () => ({
          settings: {
            jos: {
              headers: [{ key: 'X-Custom', value: 'private' }],
              drafts: { listCarriers: { suffix: 'carriers', queryRows: [{ key: 'scopeSet', value: 'private' }] } }
            }
          },
          credentials: { token: 't', appKey: 'k', secret: 's', identity: 'should-not-persist' },
          credentialsStored: true,
          history: [{ id: 'old', url: 'https://api.example/rest/path?scopeSet=private#fragment' }]
        }),
        saveHistory: async (rows) => { saved.histories.push(structuredClone(rows)); },
        saveSettings: async (settings) => { saved.settings.push(structuredClone(settings)); },
        saveCredentials: async (credentials) => { saved.credentials.push(structuredClone(credentials)); }
      },
      app: { info: async () => ({}) }
    }
  };

  const { store } = await import('../src/renderer/core/store.js');
  await store.init();
  await store.addHistory({ url: 'https://api.example/rest/path?token=query-secret', body: '{"safe":"request body"}' });
  await new Promise((resolve) => setTimeout(resolve, 400));

  assert.equal(store.history[0].url, 'https://api.example/rest/path');
  assert.equal(store.history[1].url, 'https://api.example/rest/path');
  assert.equal(store.settings.jos.headers, undefined);
  assert.equal(store.settings.jos.drafts.listCarriers.queryRows, undefined);
  assert.deepEqual(Object.keys(store.credentials).sort(), ['appKey', 'remember', 'secret', 'token']);
  assert.ok(saved.histories.some((rows) => rows[0]?.url === 'https://api.example/rest/path'));
  assert.ok(saved.settings.some((settings) => !settings.jos.headers && !settings.jos.drafts.listCarriers.queryRows));
  assert.deepEqual(Object.keys(saved.credentials[0]).sort(), ['appKey', 'remember', 'secret', 'token']);
});
