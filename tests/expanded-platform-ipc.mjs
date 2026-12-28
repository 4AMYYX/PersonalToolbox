import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { EXPANDED_PLATFORM_CONFIGS } from '../src/platforms/expanded-platforms.js';

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-expanded-ipc-'));
const handlers = new Map();
mock.module('electron', { namedExports: {
  app: { getPath: () => directory }, ipcMain: { handle: (channel, callback) => handlers.set(channel, callback) },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (text) => Buffer.from(text).reverse(),
    decryptStringAsync: async (bytes) => ({ result: Buffer.from(bytes).reverse().toString('utf8'), shouldReEncrypt: false })
  }
} });
const { registerPlatformDataIpc, clearPlatformData, platformDataInfo } = await import('../src/main/ipc/platform-data.js');
registerPlatformDataIpc();
const invoke = (id, action, input) => handlers.get('platform-state:action')({}, id, action, input);
test.after(async () => {
  assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
  assert.ok(path.basename(directory).startsWith('toolbox-expanded-ipc-'));
  await fs.rm(directory, { recursive: true, force: true });
});
for (const config of EXPANDED_PLATFORM_CONFIGS) test(`${config.name}独立加密授权字段、历史、去重与删除`, async () => {
  const credentials = Object.fromEntries(config.auth.map((field) => [field.fieldId, `${config.id}-${field.fieldId}-private`]));
  const saved = await invoke(config.id, 'save-credentials', credentials);
  assert.equal(saved.status, 'saved');
  assert.equal(Object.keys(saved.record).length, config.auth.length + 2);
  assert.equal((await invoke(config.id, 'save-credentials', credentials)).status, 'duplicate');
  const record = await invoke(config.id, 'add-history', { url: 'https://example.com/path?secret=private', snapshot: { version: 1, request: { body: config.id }, response: { body: 'response-' + config.id } } });
  assert.equal(record.url, 'https://example.com/path');
  assert.equal((await invoke(config.id, 'get-history', record.id)).request.body, config.id);
  const bytes = await fs.readFile(path.join(directory, 'platforms', `${config.id}.bin`));
  assert.equal(bytes.includes(Buffer.from(`${config.id}-token-private`)), false);
  await invoke(config.id, 'delete-credentials', saved.record.id);
  assert.equal((await invoke(config.id, 'load')).credentialHistory.length, 0);
});
test('所有新平台重建存储后可读，彼此隔离，全局清除覆盖全部文件', async () => {
  const fresh = await import('../src/main/ipc/platform-data.js?reload=expanded');
  assert.equal((await fresh.platformDataInfo()).historyCount, 10);
  assert.equal((await invoke('jd-logistics-cloud', 'load')).history.length, 0);
  for (const config of EXPANDED_PLATFORM_CONFIGS) assert.equal((await invoke(config.id, 'load')).history.length, 1);
  assert.equal((await platformDataInfo()).historyCount, 10);
  await clearPlatformData();
  assert.equal((await platformDataInfo()).historyCount, 0);
  for (const config of EXPANDED_PLATFORM_CONFIGS) await assert.rejects(fs.stat(path.join(directory, 'platforms', `${config.id}.bin`)), { code: 'ENOENT' });
});
