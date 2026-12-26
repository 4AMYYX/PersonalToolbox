import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createHistorySnapshot, historyDetailSnapshot } from '../src/shared/request-history.js';
import { RequestHistoryStore } from '../src/main/request-history-store.js';

const request = () => ({ url: 'https://example.com/orders/JD1?query=private', urlTemplate: 'https://example.com/orders/{code}', method: 'PATCH', headers: { 'X-Token': 'sensitive-token' }, queryParams: [{ key: 'query', value: 'private' }], pathParams: [{ key: 'code', value: 'JD1' }], body: '{"request":true}', signString: 'secret-in-canonical', sign: 'known-sign', sortedEntries: [{ key: 'code', value: 'JD1', source: 'path' }], curl: 'curl private', sentAt: 1700000000000 });
const response = () => ({ status: 503, headers: { 'x-response': 'recorded' }, body: '{"error":"original"}', ms: 12, size: 20, finalUrl: 'https://example.com/final', redirected: true });

test('历史快照深复制请求和响应，后续编辑与格式化不改变原始记录', () => {
  const req = request(); const res = response();
  const snapshot = createHistorySnapshot(req, res);
  req.headers['X-Token'] = 'edited'; req.pathParams[0].value = 'edited'; res.headers['x-response'] = 'edited'; res.body = 'edited';
  const detail = historyDetailSnapshot({ at: 0, apiName: '测试' }, snapshot);
  assert.equal(detail.headers['X-Token'], 'sensitive-token');
  assert.equal(detail.pathParams[0].value, 'JD1');
  assert.equal(detail.response.headers['x-response'], 'recorded');
  assert.equal(detail.responseBody, '{"error":"original"}');
  assert.equal(detail.response.finalUrl, 'https://example.com/final');
});

test('旧历史不伪造请求头、路径参数、Query、签名或响应报文', () => {
  const detail = historyDetailSnapshot({ url: 'https://example.com/old', method: 'POST', at: 1, body: '{}', status: 400 }, null);
  assert.equal(detail.incomplete, true);
  assert.equal(detail.headers, undefined);
  assert.equal(detail.queryParams, undefined);
  assert.equal(detail.pathParams, undefined);
  assert.equal(detail.sign, undefined);
  assert.equal(detail.responseBody, undefined);
  assert.equal(detail.body, '{}');
});

test('网络失败与空响应区分，保留实际请求快照和错误信息', () => {
  const snapshot = createHistorySnapshot(request(), { status: 0, body: '', headers: {}, error: { message: '连接失败' } });
  const detail = historyDetailSnapshot({}, snapshot);
  assert.equal(detail.response.status, 0);
  assert.equal(detail.responseBody, '');
  assert.equal(detail.response.error, '连接失败');
  assert.equal(detail.url, request().url);
});

test('加密快照丢失时不将索引中的空白 body 伪装为空请求体', () => {
  const detail = historyDetailSnapshot({ body: '', snapshotAvailable: true, snapshotRef: 'missing', url: 'https://example.com' }, null);
  assert.equal(detail.body, undefined);
  assert.equal(detail.recordedFields.includes('body'), false);
});

async function storage(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-history-test-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('toolbox-history-test-'));
    await fs.rm(directory, { recursive: true, force: true });
  });
  const key = crypto.randomBytes(32);
  let enabled = true;
  const options = {
    directory: () => directory, available: async () => enabled,
    encrypt: async (text) => {
      const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
    },
    decrypt: async (base64) => {
      const bytes = Buffer.from(base64, 'base64');
      const cipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      cipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
    }
  };
  return { directory, options, store: new RequestHistoryStore(options), setEnabled: (value) => { enabled = value; } };
}

test('完整快照加密落盘，新存储实例可回读，长响应不按旧 256K 规则截断', async (t) => {
  const { directory, options, store } = await storage(t);
  const snapshot = createHistorySnapshot(request(), { ...response(), body: '长响应'.repeat(150000) });
  const ref = await store.write(snapshot);
  const bytes = await fs.readFile(store.file(ref));
  assert.equal(bytes.includes(Buffer.from('sensitive-token')), false);
  assert.equal(bytes.includes(Buffer.from('secret-in-canonical')), false);
  assert.equal((await fs.readdir(directory)).filter((name) => name.endsWith('.tmp')).length, 0);
  assert.deepEqual(await new RequestHistoryStore(options).read(ref), snapshot);
});

test('加密不可用时拒绝保存且不生成明文文件', async (t) => {
  const { directory, store, setEnabled } = await storage(t);
  setEnabled(false);
  await assert.rejects(store.write(createHistorySnapshot(request(), response())), /加密不可用/);
  assert.deepEqual(await fs.readdir(directory), []);
});

test('历史文件读取拒绝路径穿越，丢失、损坏文件明确报错，删除快照不影响其他文件', async (t) => {
  const { directory, store } = await storage(t);
  for (const value of ['../settings', '..\\settings', '/absolute', '', 'fake-id']) {
    await assert.rejects(store.read(value), /标识无效/);
  }
  const ref = await store.write(createHistorySnapshot(request(), response()));
  await fs.writeFile(path.join(directory, 'keep.txt'), 'keep');
  await fs.writeFile(store.file(ref), 'corrupt');
  await assert.rejects(store.read(ref));
  await store.remove(ref);
  await assert.rejects(store.read(ref), /ENOENT/);
  assert.equal(await fs.readFile(path.join(directory, 'keep.txt'), 'utf8'), 'keep');
});
