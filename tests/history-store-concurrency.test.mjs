import test from 'node:test';
import assert from 'node:assert/strict';

test('连续请求在历史落盘期间不丢记录，快照隔离，清空失败保留已有数据', async () => {
  let releaseFirst;
  let calls = 0;
  let failClear = false;
  globalThis.window = { toolbox: { state: {
    saveHistory: async (rows) => {
      const copy = structuredClone(rows);
      if (++calls === 1) await new Promise((resolve) => { releaseFirst = resolve; });
      if (!copy.length && failClear) throw new Error('test save failure');
      return copy.map(({ snapshot, ...row }) => ({ ...row, snapshotAvailable: Boolean(snapshot) }));
    }
  } } };
  const { store } = await import('../src/renderer/core/store.js');
  const original = { version: 1, request: { body: 'first-body', headers: { token: 'first-token' } }, response: { body: 'first-response' } };
  const first = store.addHistory({ id: 'one', url: 'https://example.com/one', snapshot: original });
  await new Promise((resolve) => setImmediate(resolve));
  const second = store.addHistory({ id: 'two', url: 'https://example.com/two', snapshot: { version: 1 } });
  original.request.headers.token = 'edited';
  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(store.history.map((entry) => entry.id), ['two', 'one']);
  const read = await store.getHistorySnapshot(store.history[1]);
  assert.equal(read.request.headers.token, 'first-token');
  read.request.headers.token = 'mutated-after-read';
  assert.equal((await store.getHistorySnapshot(store.history[1])).request.headers.token, 'first-token');
  failClear = true;
  await assert.rejects(store.clearHistory(), /test save failure/);
  assert.equal(store.history.length, 2);
  failClear = false;
  await store.clearHistory();
  assert.equal(store.history.length, 0);
});
