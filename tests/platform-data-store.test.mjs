import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { EncryptedPlatformStore } from '../src/main/platform-data-store.js';

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-platform-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const key = crypto.randomBytes(32);
  const options = {
    file: () => path.join(directory, 'platform.bin'), available: async () => true,
    encrypt: async (text) => {
      const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const bytes = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
    },
    decrypt: async (bytes) => {
      const cipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)); cipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
    }
  };
  return { directory, options, store: new EncryptedPlatformStore(options) };
}
const credentials = { token: 'private-token', appKey: 'private-key', secret: 'private-secret' };
const history = (name = 'sample') => ({ apiId: name, url: 'https://api.jdl.com/path?access_token=private-token', status: 200, snapshot: { version: 1, request: { body: name }, response: { body: 'long response' } } });

test('平台授权、草稿和历史加密持久化，新实例可回读且摘要不含Query', async (t) => {
  const { store, options } = await fixture(t);
  await store.dispatch('save-credentials', credentials);
  await store.dispatch('save-settings', { drafts: { api: { overrides: { body: '[{"draft":1}]', queryRows: credentials } } } });
  const record = await store.dispatch('add-history', history());
  assert.equal(record.url, 'https://api.jdl.com/path'); assert.equal(record.snapshot, undefined);
  const bytes = await fs.readFile(options.file());
  for (const text of ['private-token', 'private-key', 'private-secret', 'long response']) assert.equal(bytes.includes(Buffer.from(text)), false);
  const loaded = await new EncryptedPlatformStore(options).dispatch('load');
  assert.equal(loaded.credentialHistory[0].secret, credentials.secret);
  assert.equal(loaded.history[0].snapshotAvailable, true);
  assert.equal(loaded.settings.drafts.api.overrides.queryRows, undefined);
  assert.deepEqual(await store.dispatch('get-history', record.id), history().snapshot);
});
test('授权去重、删除和并发历史串行保存不丢记录', async (t) => {
  const { store } = await fixture(t);
  const saved = await store.dispatch('save-credentials', credentials);
  assert.equal((await store.dispatch('save-credentials', credentials)).status, 'duplicate');
  await Promise.all(Array.from({ length: 4 }, (_, i) => store.dispatch('add-history', history(String(i)))));
  assert.equal((await store.dispatch('load')).history.length, 4);
  await store.dispatch('delete-credentials', saved.record.id);
  assert.equal((await store.dispatch('load')).credentialHistory.length, 0);
  await store.dispatch('clear-history'); assert.equal((await store.dispatch('load')).history.length, 0);
});
test('系统加密不可用时拒绝保存，不产生明文；恢复后可以保存', async (t) => {
  const { store, options } = await fixture(t);
  store.available = async () => false;
  await assert.rejects(store.dispatch('save-credentials', credentials), /加密不可用/);
  await assert.rejects(fs.stat(options.file()), { code: 'ENOENT' });
  assert.equal((await store.dispatch('load')).credentialHistory.length, 0);
  store.available = async () => true;
  assert.equal((await store.dispatch('save-credentials', credentials)).status, 'saved');
});
test('加密失败不提交内存状态、不覆盖旧文件，失败后的写入链可以恢复', async (t) => {
  const { store, options } = await fixture(t);
  await store.dispatch('save-credentials', credentials); const before = await fs.readFile(options.file());
  store.encrypt = async () => { throw new Error('simulated encryption failure'); };
  await assert.rejects(store.dispatch('clear-history').then(() => store.dispatch('save-credentials', { ...credentials, token: 'different' })), /simulated/);
  assert.deepEqual(await fs.readFile(options.file()), before);
  assert.equal((await store.dispatch('load')).credentialHistory.length, 1);
  store.encrypt = options.encrypt;
  await store.dispatch('add-history', history()); assert.equal((await store.dispatch('load')).history.length, 1);
});
test('历史上限20条与平台文件隔离，清除不影响相邻文件', async (t) => {
  const { store, directory, options } = await fixture(t);
  await fs.writeFile(path.join(directory, 'sp-api-existing.json'), 'keep');
  for (let i = 0; i < 22; i++) await store.dispatch('add-history', history(String(i)));
  const loaded = await store.dispatch('load'); assert.equal(loaded.history.length, 20); assert.equal(loaded.history[0].apiId, '21');
  await store.dispatch('clear'); await assert.rejects(fs.stat(options.file()), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(directory, 'sp-api-existing.json'), 'utf8'), 'keep');
});

test('快照与索引分离，索引提交失败回滚新快照，编辑草稿不重写旧快照', async (t) => {
  const { store, options } = await fixture(t);
  const saved = await store.dispatch('add-history', history());
  const snapshotFile = store.snapshots.file(saved.snapshotRef);
  const before = await fs.readFile(snapshotFile);
  await store.dispatch('save-settings', { drafts: { one: { overrides: { body: '[1]' } } } });
  assert.deepEqual(await fs.readFile(snapshotFile), before);
  assert.equal((await fs.readFile(options.file())).includes(Buffer.from('long response')), false);
  let calls = 0;
  store.encrypt = async (text) => { if (++calls === 2) throw new Error('index failure'); return options.encrypt(text); };
  await assert.rejects(store.dispatch('add-history', history('rollback')), /index failure/);
  assert.equal((await store.dispatch('load')).history.length, 1);
  assert.equal((await fs.readdir(store.snapshots.directory())).length, 1);
  store.encrypt = options.encrypt;
  await store.dispatch('clear-history');
  assert.deepEqual(await fs.readdir(store.snapshots.directory()), []);
});
