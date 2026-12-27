import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-logistics-ipc-'));
const handlers = new Map();
let available = true;
mock.module('electron', { namedExports: {
  app: { getPath: () => directory }, ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
  safeStorage: {
    isEncryptionAvailable: () => available,
    isAsyncEncryptionAvailable: async () => available,
    encryptString: (text) => Buffer.from(text).reverse(), decryptString: (bytes) => Buffer.from(bytes).reverse().toString('utf8'),
    encryptStringAsync: async (text) => Buffer.from(text).reverse(),
    decryptStringAsync: async (bytes) => ({ result: Buffer.from(bytes).reverse().toString('utf8'), shouldReEncrypt: false })
  }
} });
const { registerStoreIpc } = await import('../src/main/ipc/store.js');
const { registerPlatformDataIpc } = await import('../src/main/ipc/platform-data.js');
registerStoreIpc(); registerPlatformDataIpc();
const action = (name, value) => handlers.get('platform-state:action')({}, 'jd-logistics-cloud', name, value);
test.after(async () => {
  assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
  assert.ok(path.basename(directory).startsWith('toolbox-logistics-ipc-'));
  await fs.rm(directory, { recursive: true, force: true });
});
test('物流云IPC平台白名单和操作白名单拒绝任意路径或操作', async () => {
  assert.throws(() => handlers.get('platform-state:action')({}, '../../outside', 'load'), /未注册/);
  await assert.rejects(action('invalid-action'), /不支持/);
});
test('物流云授权和历史不进入SP数据，data:info统计新平台文件', async () => {
  const initial = await handlers.get('state:load')({});
  await action('save-credentials', { token: 'jdl-only-token', appKey: 'jdl-key', secret: 'jdl-secret' });
  const saved = await action('add-history', { url: 'https://api.jdl.com/path?access_token=token', snapshot: { version: 1, request: { body: '[1]' }, response: { body: '{"ok":true}' } } });
  assert.equal((await action('get-history', saved.id)).request.body, '[1]');
  const sp = await handlers.get('state:load')({});
  assert.deepEqual(sp.history, initial.history); assert.deepEqual(sp.credentialHistory, initial.credentialHistory);
  const info = await handlers.get('data:info')({}); assert.ok(info.size > 0); assert.equal(info.historyCount, 1);
});
test('加密不可用时不保存新授权，显式全局清除同时清除新平台', async () => {
  available = false;
  await assert.rejects(action('save-credentials', { token: 'new', appKey: 'new', secret: 'new' }), /加密不可用/);
  await handlers.get('data:clear')({});
  available = true;
  const state = await action('load'); assert.equal(state.history.length, 0); assert.equal(state.credentialHistory.length, 0);
  await assert.rejects(fs.stat(path.join(directory, 'platforms', 'jd-logistics-cloud.bin')), { code: 'ENOENT' });
});
