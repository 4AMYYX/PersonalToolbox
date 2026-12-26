import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHistorySnapshot } from '../src/shared/request-history.js';

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-history-ipc-'));
const handlers = new Map();
let available = true;
mock.module('electron', { namedExports: {
  app: { getPath: () => directory }, ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
  safeStorage: {
    isEncryptionAvailable: () => available,
    encryptString: (text) => Buffer.from(text).reverse(),
    decryptString: (bytes) => Buffer.from(bytes).reverse().toString('utf8')
  }
} });
await fs.writeFile(path.join(directory, 'settings.json'), JSON.stringify({
  settings: { theme: 'dark', jos: { addressConfigMigrationVersion: 1, drafts: { postWaybill: { body: 'keep-draft' } } } },
  history: [{ id: 'old', url: 'https://example.com/old', body: '{}', status: 400 }]
}));
const { registerStoreIpc } = await import('../src/main/ipc/store.js');
registerStoreIpc();
const invoke = (name, ...args) => handlers.get(name)({}, ...args);

test.after(async () => {
  assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
  assert.ok(path.basename(directory).startsWith('toolbox-history-ipc-'));
  await fs.rm(directory, { recursive: true, force: true });
});

test('主进程历史 IPC：加密保存、查询回读、旧记录兼容、清空和失败回滚', async () => {
  const initial = await invoke('state:load');
  assert.equal(initial.history[0].id, 'old');
  assert.equal(initial.settings.jos.drafts.postWaybill.body, 'keep-draft');
  const snapshot = createHistorySnapshot({ url: 'https://example.com/order/JD1?token=private-query', method: 'PATCH', headers: { token: 'private-token' }, body: 'private-body', signString: 'private-secret', pathParams: [{ key: 'id', value: 'JD1' }] }, { status: 200, headers: { response: 'saved' }, body: 'response-original' });
  let records = await invoke('history:save', [{ id: 'new', url: snapshot.request.url, body: 'private-body', snapshot }, ...initial.history]);
  assert.equal(records[0].body, '');
  assert.equal(records[0].url.includes('?'), false);
  assert.equal(records[0].snapshotAvailable, true);
  assert.deepEqual(await invoke('history:get', 'new'), snapshot);
  assert.equal(await invoke('history:get', 'old'), null);
  assert.equal((await invoke('state:load')).history.length, 2);
  const settingsText = await fs.readFile(path.join(directory, 'settings.json'), 'utf8');
  for (const secret of ['private-token', 'private-query', 'private-body', 'private-secret', 'response-original']) assert.equal(settingsText.includes(secret), false);
  const ref = records[0].snapshotRef;
  records = await invoke('history:save', [{ ...records[0], snapshot: { ...snapshot, response: { body: 'mutated' } } }, ...records.slice(1)]);
  assert.equal(records[0].snapshotRef, ref, '既有快照不被后续编辑覆盖');
  assert.equal((await invoke('history:get', 'new')).response.body, 'response-original');
  available = false;
  const before = await fs.readFile(path.join(directory, 'settings.json'), 'utf8');
  await assert.rejects(invoke('history:save', [{ id: 'blocked', snapshot, body: 'private-body' }, ...records]), /加密不可用/);
  assert.equal(await fs.readFile(path.join(directory, 'settings.json'), 'utf8'), before);
  available = true;
  await assert.rejects(invoke('history:get', '../settings'), /不存在/);
  await invoke('history:save', []);
  assert.equal((await invoke('state:load')).history.length, 0);
  assert.deepEqual(await fs.readdir(path.join(directory, 'request-history')), []);
  assert.equal((await invoke('state:load')).settings.jos.drafts.postWaybill.body, 'keep-draft');
});

test('最近20条上限清理过期快照，清空全部数据清除对应文件', async () => {
  const snapshot = createHistorySnapshot({ url: 'https://example.com/a', headers: {}, body: '{}' }, { status: 200, body: '{}' });
  let records = [];
  for (let index = 0; index < 22; index += 1) records = await invoke('history:save', [{ id: `entry-${index}`, snapshot }, ...records]);
  assert.equal(records.length, 20);
  assert.equal((await fs.readdir(path.join(directory, 'request-history'))).length, 20);
  assert.equal(records[0].id, 'entry-21');
  await invoke('data:clear');
  assert.deepEqual(await fs.readdir(path.join(directory, 'request-history')), []);
});

test('索引写入失败回滚新快照，重新加载主进程模块后仍能读取已保存快照', async () => {
  await invoke('state:load');
  const snapshot = createHistorySnapshot({ url: 'https://example.com/restart', method: 'PATCH', body: 'restart-original', headers: { token: 'restart-secret' } }, { status: 200, body: 'restart-response' });
  const records = await invoke('history:save', [{ id: 'restart', snapshot }]);
  const settingsFile = path.join(directory, 'settings.json');
  const backupFile = path.join(directory, 'settings-backup.json');
  const before = await fs.readFile(settingsFile, 'utf8');
  await fs.rename(settingsFile, backupFile);
  await fs.mkdir(settingsFile);
  try {
    await assert.rejects(invoke('history:save', [{ id: 'write-failed', snapshot }, ...records]));
    assert.deepEqual(await fs.readdir(path.join(directory, 'request-history')), [`${records[0].snapshotRef}.bin`]);
  } finally {
    await fs.rmdir(settingsFile);
    await fs.rename(backupFile, settingsFile);
  }
  assert.equal(await fs.readFile(settingsFile, 'utf8'), before);
  const restarted = await import('../src/main/ipc/store.js?history-restart-test');
  handlers.clear();
  restarted.registerStoreIpc();
  const loaded = await invoke('state:load');
  assert.equal(loaded.history[0].id, 'restart');
  assert.equal(loaded.history[0].snapshotAvailable, true);
  assert.deepEqual(await invoke('history:get', 'restart'), snapshot);
  await invoke('history:save', []);
});
