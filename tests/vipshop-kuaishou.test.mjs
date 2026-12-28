import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import vectors from './fixtures/vipshop-kuaishou-vectors.json' with { type: 'json' };
import { getPlatformSigner } from '../src/main/signers/index.js';
import { getRendererPlatform } from '../src/platforms/renderer-registry.js';
import { forward } from '../src/main/http-core.js';

for (const vector of vectors) {
  test(`${vector.platformId}/${vector.method} 独立Python向量、实际body和保留原始输入`, () => {
    const original = structuredClone(vector.payload);
    const snapshot = getPlatformSigner(vector.platformId)(original);
    assert.deepEqual(original, vector.payload);
    assert.equal(snapshot.sign, vector.expectedSign);
    assert.equal(snapshot.signString, vector.expectedSignString);
    assert.equal(snapshot.body, vector.expectedBody);
    const params = new URL(snapshot.url).searchParams;
    for (const key of ['secret', 'signSecret', 'templateUrl', 'targetPlatform', 'ignored']) assert.equal(params.has(key), false);
    assert.equal(params.get('zExtra'), '中文 &+=/%');
    assert.equal(params.get('aEmpty'), '');
    assert.equal(params.get('sign'), snapshot.sign);
    assert.equal(snapshot.curl.includes('test-secret'), false);
    assert.equal(snapshot.curl.includes('--data-raw'), Boolean(vector.expectedBody));
    const bodyEntry = snapshot.sortedEntries.find(({ source }) => source === 'body');
    if (vector.platformId === 'vipshop') assert.equal(bodyEntry?.value || '', vector.expectedBody);
    else {
      assert.equal(params.get('method'), 'open.express.custom.tempate.list.query');
      assert.equal(snapshot.computedValues.protocolMethod, params.get('method'));
      assert.equal(params.get('param'), vector.payload.queryRows.find(({ key }) => key === 'param').value);
    }
  });
  test(`${vector.platformId}/${vector.method} 本地HTTP收到的字节与签名快照一致`, async (t) => {
    let received;
    const server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      received = { method: req.method, url: req.url, body: Buffer.concat(chunks).toString('utf8'), headers: req.headers };
      res.end('{"ok":true}');
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.closeAllConnections(); server.close(); });
    const payload = structuredClone(vector.payload);
    payload.urlBase = `http://127.0.0.1:${server.address().port}${new URL(payload.urlBase).pathname}`;
    const response = await forward(payload);
    const snapshot = response.requestSnapshot;
    assert.equal(response.status, 200);
    assert.equal(received.method, vector.method);
    assert.equal(received.body, vector.expectedBody);
    assert.equal(snapshot.sign, vector.expectedSign);
    assert.equal(received.url, new URL(snapshot.url).pathname + new URL(snapshot.url).search);
    const expectedType = ['GET', 'HEAD', 'TRACE'].includes(vector.method) ? undefined
      : `${vector.platformId === 'kuaishou' ? 'application/x-www-form-urlencoded' : 'application/json'}; charset=utf-8`;
    assert.equal(received.headers['content-type'], expectedType);
    assert.equal(snapshot.headers['Content-Type'], expectedType);
  });
}

test('唯品会拒绝空报文和非对象报文，GET不受保留草稿影响', () => {
  for (const body of ['', ' ', '{', '[]', 'null', '1']) {
    const payload = structuredClone(vectors.find(({ platformId, method }) => platformId === 'vipshop' && method === 'POST').payload);
    payload.body = body;
    assert.throws(() => getPlatformSigner('vipshop')(payload), /请求报文|JSON/);
    payload.method = 'GET';
    assert.equal(getPlatformSigner('vipshop')(payload).body, '');
  }
});

test('快手拒绝非对象param及与本地实现不符的签名算法', () => {
  const make = () => structuredClone(vectors.find(({ platformId }) => platformId === 'kuaishou').payload);
  for (const value of ['{', '[]', 'null', '1', '"string"']) {
    const payload = make(); payload.queryRows.find(({ key }) => key === 'param').value = value;
    assert.throws(() => getPlatformSigner('kuaishou')(payload), /param/);
  }
  const blank = make(); blank.queryRows.find(({ key }) => key === 'param').value = '';
  assert.equal(new URL(getPlatformSigner('kuaishou')(blank).url).searchParams.get('param'), '');
  const badMethod = make(); badMethod.queryRows.find(({ key }) => key === 'signMethod').value = 'HMAC_SHA256';
  assert.throws(() => getPlatformSigner('kuaishou')(badMethod), /signMethod=MD5/);
});

test('两平台图标是本地真实图像，adapter暴露同一平台资源且密钥默认忽略', async () => {
  for (const [id, filename, magic] of [['vipshop', 'logo.jpg', [255, 216, 255]], ['kuaishou', 'logo.png', [137, 80, 78, 71]]]) {
    const platform = getRendererPlatform(id);
    assert.equal(platform.logoUrl, `app://bundle/platforms/${id}/${filename}`);
    const bytes = await fs.readFile(new URL(`../src/platforms/${id}/${filename}`, import.meta.url));
    assert.deepEqual([...bytes.subarray(0, magic.length)], magic);
    const apiId = id === 'vipshop' ? 'getPrintTemplate' : 'customTemplateList';
    const secret = platform.parameterConfig.resolve(platform.parameterConfig.default, apiId).queryConfig.find(({ fieldId }) => fieldId === 'secret');
    assert.equal(secret.ignoreByDefault, true);
    assert.equal(secret.ignoreAllowed, false);
  }
});
