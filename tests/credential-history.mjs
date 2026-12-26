import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const handlers = new Map();
let userDataDirectory = '';
let encryptionAvailable = true;
let asyncReencryptRemaining = 0;
let legacyAsyncStringResult = false;
let asyncDecryptCalls = 0;
const electronMock = {
  app: { getPath: () => userDataDirectory },
  ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => encryptionAvailable,
    isEncryptionAvailable: () => encryptionAvailable,
    encryptStringAsync: async (value) => Buffer.from(`mock-encrypted:${value}`, 'utf8'),
    decryptStringAsync: async (value) => {
      asyncDecryptCalls += 1;
      const result = Buffer.from(value).toString('utf8').replace(/^mock-encrypted:/, '');
      if (legacyAsyncStringResult) return result;
      const shouldReEncrypt = asyncReencryptRemaining > 0;
      if (shouldReEncrypt) asyncReencryptRemaining -= 1;
      return { result, shouldReEncrypt };
    },
    encryptString: (value) => Buffer.from(`mock-encrypted:${value}`, 'utf8'),
    decryptString: (value) => Buffer.from(value).toString('utf8').replace(/^mock-encrypted:/, '')
  }
};

mock.module('electron', {
  namedExports: electronMock
});

const {
  MAX_CREDENTIAL_HISTORY_ITEMS,
  normalizeCredentialHistoryEntry,
  planCredentialHistorySave,
  registerStoreIpc
} = await import('../src/main/ipc/store.js');

test('IPC 仅持久化加密历史、可解密回读，并在加密不可用时 fail closed', async (t) => {
  userDataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'credential-history-'));
  t.after(async () => fs.rm(userDataDirectory, { recursive: true, force: true }));
  await fs.writeFile(path.join(userDataDirectory, 'settings.json'), JSON.stringify({
    settings: { jos: { addressConfigMigrationVersion: 1 } },
    history: [{ id: 'old-query', url: 'https://api-cn-pre.jd.com/rest/sp-order/v0/carriers?scopeSet=private-value' }]
  }));
  handlers.clear();
  encryptionAvailable = true;
  registerStoreIpc();

  const invoke = (channel, ...args) => handlers.get(channel)({}, ...args);
  const first = await invoke('credential-history:save', {
    appKey: 'app-key', token: 'token-1', secret: 'secret-1',
    authorizationFieldIds: ['appKey', 'token', 'secret']
  });
  assert.equal(first.status, 'saved');
  await invoke('credentials:save', {
    appKey: 'stored-app-key', token: 'stored-token', secret: 'stored-secret', remember: true
  });

  const filePath = path.join(userDataDirectory, 'settings.json');
  const diskText = await fs.readFile(filePath, 'utf8');
  const disk = JSON.parse(diskText);
  assert.equal(disk.credentialHistory.length, 1);
  assert.equal(disk.credentialHistory[0].enc, 'safeStorage');
  assert.equal(diskText.includes('app-key'), false);
  assert.equal(diskText.includes('token-1'), false);
  assert.equal(diskText.includes('secret-1'), false);
  assert.equal(diskText.includes('stored-app-key'), false);
  assert.equal(diskText.includes('stored-token'), false);
  assert.equal(diskText.includes('stored-secret'), false);

  const loaded = await invoke('state:load');
  assert.deepEqual(
    { appKey: loaded.credentials.appKey, token: loaded.credentials.token, secret: loaded.credentials.secret },
    { appKey: 'stored-app-key', token: 'stored-token', secret: 'stored-secret' },
    '兼容新版 safeStorage 对当前凭据解密'
  );
  assert.deepEqual(loaded.credentialHistory.map(({ appKey, token, secret }) => ({ appKey, token, secret })), [
    { appKey: 'app-key', token: 'token-1', secret: 'secret-1' }
  ]);
  assert.equal(loaded.history[0].url, 'https://api-cn-pre.jd.com/rest/sp-order/v0/carriers');
  assert.equal((await fs.readFile(filePath, 'utf8')).includes('private-value'), false);

  asyncReencryptRemaining = 1;
  const beforeRotationRead = asyncDecryptCalls;
  const afterRotationRead = await invoke('state:load');
  assert.equal(afterRotationRead.credentialHistory.length, 1);
  assert.equal(asyncDecryptCalls - beforeRotationRead, 3, '当前凭据解密一次，历史凭据遇到密钥轮换提示后再解密一次');

  const duplicate = await invoke('credential-history:save', {
    appKey: 'app-key', token: 'token-1', secret: 'secret-1',
    authorizationFieldIds: ['secret', 'token', 'appKey']
  });
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(duplicate.duplicate, true);
  assert.equal((await invoke('state:load')).credentialHistory[0].secret, 'secret-1');

  const changedSecret = await invoke('credential-history:save', {
    appKey: 'app-key', token: 'token-1', secret: 'replacement-secret',
    authorizationFieldIds: ['appKey', 'token', 'secret']
  });
  assert.equal(changedSecret.status, 'saved', '授权字段配置包含 Secret 时，Secret 不同时作为另一组授权保存');

  const secondToken = await invoke('credential-history:save', {
    appKey: 'app-key', token: 'token-2', secret: 'secret-2',
    authorizationFieldIds: ['appKey', 'token', 'secret']
  });
  assert.equal(secondToken.status, 'saved');
  assert.equal((await invoke('state:load')).credentialHistory.length, 3);

  legacyAsyncStringResult = true;
  assert.equal((await invoke('state:load')).credentialHistory.length, 3, '兼容异步 API 直接返回字符串的实现');
  legacyAsyncStringResult = false;

  await assert.rejects(
    invoke('credential-history:save', { appKey: 'app-key', token: ' ', secret: 'secret' }),
    (error) => error.code === 'INVALID_CREDENTIALS'
  );

  encryptionAvailable = false;
  const beforeUnavailableSave = await fs.readFile(filePath, 'utf8');
  await assert.rejects(
    invoke('credential-history:save', { appKey: 'app-key', token: 'token-3', secret: 'secret-3' }),
    (error) => error.code === 'ENCRYPTION_UNAVAILABLE'
  );
  assert.equal(await fs.readFile(filePath, 'utf8'), beforeUnavailableSave);
});

test('授权历史要求三项凭证且会 trim 空白', () => {
  assert.throws(
    () => normalizeCredentialHistoryEntry({ appKey: 'key', token: 'token', secret: '   ' }),
    (error) => error.code === 'INVALID_CREDENTIALS'
  );
  assert.throws(
    () => normalizeCredentialHistoryEntry({ appKey: ' ', token: 'token', secret: 'secret' }),
    (error) => error.code === 'INVALID_CREDENTIALS'
  );
  assert.deepEqual(
    normalizeCredentialHistoryEntry({ appKey: ' key ', token: ' token\n', secret: ' secret ' }),
    { appKey: 'key', token: 'token', secret: 'secret' }
  );
});

test('按配置列出的授权字段整体去重，并保留已存在的记录', () => {
  const original = { id: 'old', appKey: 'key', token: 'token', secret: 'old-secret', at: 10 };
  const records = [original];
  const plan = planCredentialHistorySave(records, {
    appKey: ' key ',
    token: ' token ',
    secret: ' old-secret '
  }, ['secret', 'token', 'appKey']);

  assert.equal(plan.status, 'duplicate');
  assert.equal(plan.records, records);
  assert.deepEqual(records, [original]);
  assert.equal(records[0].secret, 'old-secret');
});

test('配置授权字段中的任一值变化时，保存为新的授权组合', () => {
  const original = { id: 'old', appKey: 'key', token: 'token', secret: 'old-secret' };
  const plan = planCredentialHistorySave([original], {
    appKey: 'key', token: 'token', secret: 'new-secret'
  }, ['appKey', 'token', 'secret']);

  assert.equal(plan.status, 'saved');
  assert.deepEqual(plan.candidate, { appKey: 'key', token: 'token', secret: 'new-secret' });
});

test('相同 App-Key 的不同 Access-Token 可以分别保存', () => {
  const first = { appKey: 'key', token: 'token-1', secret: 'secret-1' };
  const plan = planCredentialHistorySave([first], {
    appKey: 'key',
    token: 'token-2',
    secret: 'secret-2'
  });

  assert.equal(plan.status, 'saved');
  assert.deepEqual(plan.candidate, { appKey: 'key', token: 'token-2', secret: 'secret-2' });
  assert.deepEqual(plan.records, [first]);
  assert.equal(plan.records.length, 1);
});

test('达到 100 条时拒绝新记录且不丢弃任何旧记录', () => {
  const records = Array.from({ length: MAX_CREDENTIAL_HISTORY_ITEMS }, (_, index) => ({
    id: String(index),
    appKey: `key-${index}`,
    token: `token-${index}`,
    secret: `secret-${index}`
  }));
  const before = structuredClone(records);

  assert.throws(
    () => planCredentialHistorySave(records, {
      appKey: 'new-key', token: 'new-token', secret: 'new-secret'
    }),
    (error) => error.code === 'CREDENTIAL_HISTORY_LIMIT'
  );
  assert.equal(records.length, MAX_CREDENTIAL_HISTORY_ITEMS);
  assert.deepEqual(records, before);
});
