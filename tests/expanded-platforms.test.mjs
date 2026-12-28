import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import vectors from './fixtures/expanded-platform-vectors.json' with { type: 'json' };
import { EXPANDED_PLATFORM_CONFIGS } from '../src/platforms/expanded-platforms.js';
import { getPlatformSigner } from '../src/main/signers/index.js';
import { getRendererPlatform } from '../src/platforms/renderer-registry.js';
import { forward } from '../src/main/http-core.js';
import { NAVIGATION_ITEMS, NAVIGATION_DIRECTORIES } from '../src/shared/navigation.js';

test('新增10个平台26个接口，均独立注册，不包含华为或其他未授权平台', () => {
  assert.equal(EXPANDED_PLATFORM_CONFIGS.length, 10); assert.equal(vectors.length, 26);
  assert.deepEqual(EXPANDED_PLATFORM_CONFIGS.map(({ id }) => id), ['douyin','pinduoduo','cainiao','meituan','vipshop','kuaishou','xiaohongshu','weixin','aikucun','youzan']);
  const signers = EXPANDED_PLATFORM_CONFIGS.map(({ id }) => getPlatformSigner(id));
  assert.equal(new Set(signers).size, 10);
  for (const config of EXPANDED_PLATFORM_CONFIGS) {
    const platform = getRendererPlatform(config.id);
    platform.addressConfig.validate(platform.addressConfig.default);
    const apis = platform.addressConfig.getApis(platform.addressConfig.default, config.id);
    assert.equal(apis.length, vectors.filter(({ platformId }) => platformId === config.id).length);
    assert.ok(apis.every((api) => api.suffix.startsWith('/')));
    assert.equal(platform.authorization.fields.length, config.auth.length);
    if (config.id === 'douyin') assert.equal(platform.parameterConfig.resolve(platform.parameterConfig.default, 'templateList').queryConfig.find(({ fieldId }) => fieldId === 'body').ignoreByDefault, false);
  }
  assert.throws(() => getPlatformSigner('huawei'), /不支持/);
});
test('平台入口保持顺序且导航快捷键只分配给一级目录', () => {
  assert.equal(NAVIGATION_ITEMS.length, 27);
  assert.equal(new Set(NAVIGATION_DIRECTORIES.map(({ accelerator }) => accelerator)).size, 6);
  assert.ok(NAVIGATION_ITEMS.every(item => !item.accelerator && !item.shortcutLabel));
  assert.equal(NAVIGATION_ITEMS[2].id, 'jd-logistics-cloud');
  assert.deepEqual(NAVIGATION_ITEMS.slice(6, 10).map(({ id }) => id), ['meituan','vipshop','kuaishou','xiaohongshu']);
  assert.equal(NAVIGATION_ITEMS[15].id, 'diff-tool');
  assert.equal(NAVIGATION_ITEMS[16].id, 'csv-compare');
  assert.deepEqual(NAVIGATION_ITEMS.slice(17, 25).map(({ id }) => id), ['crypto-encrypt','crypto-decrypt','res-compare','res-edit','java-decompile','jar-compare','update-jar','update-war']);
  for (const id of ['environment', 'settings']) {
    const item = NAVIGATION_ITEMS.find(entry => entry.id === id);
    assert.equal(item.accelerator, undefined);
    assert.equal(item.shortcutLabel, undefined);
  }
});
for (const vector of vectors) {
  test(`独立Python签名向量 ${vector.platformId}/${vector.apiId}`, () => {
    const payload = structuredClone(vector.payload);
    const snapshot = getPlatformSigner(vector.platformId)(payload, () => 'fixed-nonce');
    assert.equal(snapshot.sign, vector.expectedSign);
    assert.equal(snapshot.signString, vector.expectedSignString);
    assert.equal(snapshot.method, vector.payload.method);
    assert.equal(snapshot.platformId, vector.platformId);
    assert.deepEqual(payload, vector.payload, '签名不得修改用户原始输入');
    if (vector.platformId !== 'aikucun') {
      assert.equal(snapshot.url.includes('test-secret'), false);
      assert.equal(snapshot.body.includes('test-secret'), false);
      assert.equal(snapshot.curl.includes('test-secret'), false);
    } else {
      assert.equal(new URL(snapshot.url).searchParams.get('appsecret'), 'test-secret');
      assert.equal(snapshot.computedValues.nonce, 'fixed-nonce');
    }
    if (['douyin','meituan'].includes(vector.platformId)) {
      assert.equal(snapshot.headers['Content-Type'].startsWith('application/x-www-form-urlencoded'), true);
      const form = new URLSearchParams(snapshot.body);
      assert.equal(form.get(vector.platformId === 'meituan' ? 'sig' : 'sign'), snapshot.sign);
      if (vector.platformId === 'douyin') assert.deepEqual(JSON.parse(form.get('param_json')), JSON.parse(payload.body));
    }
    if (['weixin','youzan'].includes(vector.platformId)) {
      assert.equal(snapshot.sign, ''); assert.equal(new URL(snapshot.url).searchParams.has('sign'), false);
      assert.equal(new URL(snapshot.url).searchParams.get('access_token'), 'test-token 中文 &+=');
    }
    if (vector.platformId === 'xiaohongshu') {
      const data = JSON.parse(snapshot.body); assert.equal(data.sign, snapshot.sign); assert.equal(data.appId, 'test-app');
      assert.equal(new URL(snapshot.url).search, '');
    }
    if (vector.platformId === 'vipshop') {
      const params = new URL(snapshot.url).searchParams;
      assert.equal(snapshot.method, 'POST');
      assert.equal(snapshot.body, payload.body);
      assert.equal(snapshot.signString.endsWith(payload.body), true);
      assert.equal(snapshot.sign, snapshot.sign.toUpperCase());
      assert.equal(params.get('sign'), snapshot.sign);
      assert.equal(params.has('secret'), false);
      assert.equal(snapshot.headers['Content-Type'].startsWith('application/json'), true);
    }
    if (vector.platformId === 'kuaishou') {
      const params = new URL(snapshot.url).searchParams;
      assert.equal(snapshot.method, 'GET');
      assert.equal(snapshot.body, '');
      assert.equal('Content-Type' in snapshot.headers, false);
      assert.equal(snapshot.sign, snapshot.sign.toLowerCase());
      assert.equal(snapshot.signString.endsWith('signSecret=test-secret'), true);
      assert.equal(params.get('sign'), snapshot.sign);
      assert.equal(params.get('signMethod'), 'MD5');
      assert.equal(params.has('secret'), false);
      assert.equal(params.get('param'), payload.queryRows.find((row) => row.fieldId === 'param').value);
    }
  });
  test(`本地HTTP实发 ${vector.platformId}/${vector.apiId}`, async (t) => {
    let received;
    const server = http.createServer(async (req, res) => {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      received = { method: req.method, url: req.url, body: Buffer.concat(chunks).toString('utf8'), headers: req.headers };
      res.end('{"ok":true}');
    }).listen(0, '127.0.0.1');
    await once(server, 'listening'); t.after(() => server.close());
    const payload = structuredClone(vector.payload);
    payload.urlBase = `http://127.0.0.1:${server.address().port}${new URL(payload.urlBase).pathname}`;
    const result = await forward(payload);
    assert.equal(result.status, 200);
    const snapshot = result.requestSnapshot;
    assert.equal(received.method, snapshot.method); assert.equal(received.body, snapshot.body);
    assert.equal(received.url, new URL(snapshot.url).pathname + new URL(snapshot.url).search);
    assert.equal(received.headers['content-type'], snapshot.headers['Content-Type']);
  });
}
test('各平台在联网前拒绝缺失凭据、重复参数、无效时间戳与非法请求头', () => {
  for (const config of EXPANDED_PLATFORM_CONFIGS) {
    const make = () => structuredClone(vectors.find(({ platformId }) => platformId === config.id).payload);
    const p = make(); p.queryRows.find((row) => row.key === config.auth[0].key).value = '';
    assert.throws(() => getPlatformSigner(config.id)(p), /请先填写/);
    const duplicate = make(); duplicate.queryRows.push({ ...duplicate.queryRows[0] });
    assert.throws(() => getPlatformSigner(config.id)(duplicate), /重复/);
    const invalidHeader = make(); invalidHeader.headerRows = [{ key: 'X-Test', value: 'x\r\ny', enabled: true }];
    assert.throws(() => getPlatformSigner(config.id)(invalidHeader));
    const timestamp = make(); const timeRow = timestamp.queryRows.find((row) => row.fieldId === 'timestamp');
    if (timeRow) { timeRow.value = 'wrong'; assert.throws(() => getPlatformSigner(config.id)(timestamp), /时间戳/); }
  }
});
test('小红书拒绝业务JSON冒充公共参数，爱库存每次发送生成新的nonce', () => {
  const xhs = structuredClone(vectors.find(({ platformId }) => platformId === 'xiaohongshu').payload);
  xhs.body = '{"appId":"forged"}'; assert.throws(() => getPlatformSigner('xiaohongshu')(xhs), /公共字段/);
  const ak = vectors.find(({ platformId }) => platformId === 'aikucun').payload;
  assert.notEqual(getPlatformSigner('aikucun')(ak).computedValues.nonce, getPlatformSigner('aikucun')(ak).computedValues.nonce);
});
