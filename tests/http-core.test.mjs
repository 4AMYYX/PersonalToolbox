import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { forward } from '../src/main/http-core.js';
import { APIS } from '../src/renderer/tools/jos-tester/apis.js';

let server;
let base;
let receivedHeaders = {};

test.before(async () => {
  server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      receivedHeaders = request.headers;

      if (request.url === '/redirect') {
        response.writeHead(302, { Location: '/echo' });
        response.end();
        return;
      }

      if (request.url === '/redirect307') {
        response.writeHead(307, { Location: '/echo' });
        response.end();
        return;
      }

      if (request.url === '/gzip') {
        const payload = zlib.gzipSync(JSON.stringify({ compressed: true }));
        response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' });
        response.end(payload);
        return;
      }

      if (request.url === '/status503') {
        response.writeHead(503, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ code: '10206001001', message: '参数校验失败' }));
        return;
      }

      response.writeHead(200, { 'Content-Type': 'application/json', 'X-Test-Header': 'yes' });
      response.end(JSON.stringify({ method: request.method, body, headers: request.headers }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('POST 转发：方法、请求头、body、状态码与耗时', async () => {
  const result = await forward({
    url: `${base}/echo`,
    method: 'POST',
    headers: {
      'X-Custom': 'abc',
      'X-JOS-Sign-Method': 'md5',
      'Content-Length': '999',
      Host: 'evil.example.com',
      'Bad\nHeader': 'x'
    },
    body: '{"a":1}'
  });

  assert.equal(result.status, 200);
  assert.equal(result.ok, true);
  assert.equal(result.redirected, false);
  assert.ok(result.ms >= 0);
  assert.equal(result.headers['x-test-header'], 'yes');

  const echoed = JSON.parse(result.body);
  assert.equal(echoed.method, 'POST');
  assert.equal(echoed.body, '{"a":1}');
  assert.equal(echoed.headers['x-custom'], 'abc');
  assert.equal(echoed.headers['x-jos-sign-method'], 'md5');
  assert.equal(echoed.headers['content-length'], '7');
  assert.equal(echoed.headers.host, `127.0.0.1:${server.address().port}`);
});

test('GET 忽略 body，也忽略请求头里的 Content-Length', async () => {
  const result = await forward({
    url: `${base}/echo`,
    method: 'GET',
    headers: { 'Content-Length': '100' },
    body: 'should-be-ignored'
  });
  const echoed = JSON.parse(result.body);
  assert.equal(echoed.method, 'GET');
  assert.equal(echoed.body, '');
  assert.equal(echoed.headers['content-length'], undefined);
});

test('302 重定向：POST 转 GET 并丢弃 body', async () => {
  const result = await forward({
    url: `${base}/redirect`,
    method: 'POST',
    headers: { 'X-Custom': 'redirect-test' },
    body: '{"a":1}'
  });
  assert.equal(result.status, 200);
  assert.equal(result.redirected, true);
  assert.ok(result.finalUrl.endsWith('/echo'));
  const echoed = JSON.parse(result.body);
  assert.equal(echoed.method, 'GET');
  assert.equal(echoed.body, '');
});

test('307 重定向保留方法与 body', async () => {
  const result = await forward({
    url: `${base}/redirect307`,
    method: 'POST',
    body: 'keep-me'
  });
  assert.equal(result.redirected, true);
  const echoed = JSON.parse(result.body);
  assert.equal(echoed.method, 'POST');
  assert.equal(echoed.body, 'keep-me');
});

test('gzip 响应自动解压', async () => {
  const result = await forward({ url: `${base}/gzip`, method: 'GET' });
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.body), { compressed: true });
});

test('业务错误状态（503）正常返回而不是抛异常', async () => {
  const result = await forward({ url: `${base}/status503`, method: 'POST', body: '{}' });
  assert.equal(result.status, 503);
  assert.equal(result.ok, false);
  assert.equal(JSON.parse(result.body).code, '10206001001');
});

function jdPayload(overrides = {}) {
  return {
    platformId: 'jd-sp-api',
    apiId: 'testApi',
    method: 'POST',
    urlBase: `${base}/echo`,
    headerRows: [
      { kind: 'token', key: 'X-JOS-Access-Token', value: 'tok', enabled: true },
      { kind: 'appKey', key: 'X-JOS-App-Key', value: 'key', enabled: true },
      { kind: 'timestamp', key: 'X-JOS-Timestamp', value: '1700000000000', controlType: 'timestamp13', enabled: true },
      { kind: 'secret', key: 'X-JOS-App-Secret', value: 'sec', enabled: false },
      { kind: 'sign', key: 'X-JOS-Sign', value: '', enabled: true },
      { kind: 'signMethod', key: 'X-JOS-Sign-Method', value: 'md5', enabled: true }
    ],
    queryRows: [
      { key: 'z', value: '中文 空格', enabled: true },
      { key: 'a', value: 'first', enabled: true }
    ],
    contentType: 'application/custom',
    body: '{"ok":true}',
    sentAt: 1700000000000,
    ...overrides
  };
}

test('JD 平台 IPC 请求返回常规响应与实际签名快照', async () => {
  const result = await forward(jdPayload());
  assert.equal(result.status, 200);
  assert.equal(result.requestSnapshot.method, 'POST');
  assert.equal(result.requestSnapshot.url, `${base}/echo?z=%E4%B8%AD%E6%96%87+%E7%A9%BA%E6%A0%BC&a=first`);
  assert.deepEqual(result.requestSnapshot.queryParams, [
    { key: 'z', value: '中文 空格' },
    { key: 'a', value: 'first' }
  ]);
  assert.equal(result.requestSnapshot.headers['Content-Type'], 'application/custom');
  assert.equal(result.requestSnapshot.headers['X-JOS-App-Secret'], undefined);
  assert.equal(result.requestSnapshot.headers['X-JOS-Sign'], result.requestSnapshot.sign);
  assert.equal(result.requestSnapshot.headers.Accept, 'application/json');
  assert.equal(result.requestSnapshot.headers['X-JOS-Content-Type'], 'application/json; charset=utf-8');
  assert.ok(!result.requestSnapshot.sortedEntries.some(({ key }) => /^(accept|content-type)$/i.test(key)));
  assert.equal(result.requestSnapshot.sentAt, 1700000000000);
  assert.ok(result.requestSnapshot.curl.includes(result.requestSnapshot.sign));

  const echoed = JSON.parse(result.body);
  assert.equal(echoed.body, '{"ok":true}');
  assert.equal(echoed.headers['content-type'], 'application/custom');
  assert.equal(echoed.headers['x-jos-content-type'], 'application/json; charset=utf-8');
  assert.equal(echoed.headers.accept, 'application/json');
});

test('JD GET 即使空 Content-Type 也发送 Accept 和固定 JOS 内容类型，忽略自定义 Content-Type', async () => {
  const result = await forward(jdPayload({
    method: 'GET',
    contentType: '',
    body: '{"mustNotSend":true}',
    headerRows: [...jdPayload().headerRows, {
      kind: 'custom', key: 'Content-Type', value: 'text/plain', enabled: true
    }]
  }));
  const echoed = JSON.parse(result.body);
  assert.equal(echoed.method, 'GET');
  assert.equal(echoed.body, '');
  assert.equal(echoed.headers.accept, 'application/json');
  assert.equal(echoed.headers['x-jos-content-type'], 'application/json; charset=utf-8');
  assert.equal(echoed.headers['content-type'], undefined);
  assert.equal(result.requestSnapshot.headers['Content-Type'], undefined);
  assert.equal(result.requestSnapshot.headers['X-JOS-Content-Type'], 'application/json; charset=utf-8');
  assert.ok(!result.requestSnapshot.signString.includes('mustNotSend'));
});

test('JD POST 的空 Content-Type 不会从非空 body 推导，也不能由自定义行覆盖', async () => {
  const result = await forward(jdPayload({
    contentType: '',
    body: '{"stillSent":true}',
    headerRows: [...jdPayload().headerRows, {
      kind: 'custom', key: 'Content-Type', value: 'text/plain', enabled: true
    }]
  }));
  const echoed = JSON.parse(result.body);
  assert.equal(echoed.body, '{"stillSent":true}');
  assert.equal(echoed.headers['content-type'], undefined);
  assert.equal(echoed.headers['x-jos-content-type'], 'application/json; charset=utf-8');
  assert.equal(result.requestSnapshot.headers['Content-Type'], undefined);
  assert.ok(!result.requestSnapshot.sortedEntries.some(({ key }) => /content-type/i.test(key)));
});

test('JD 平台网络失败以 status 0 返回并保留签名请求快照', async () => {
  const result = await forward(jdPayload({ urlBase: 'http://127.0.0.1:1/fail' }));
  assert.equal(result.status, 0);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /拒绝连接|ECONNREFUSED/);
  assert.equal(result.requestSnapshot.url, 'http://127.0.0.1:1/fail?z=%E4%B8%AD%E6%96%87+%E7%A9%BA%E6%A0%BC&a=first');
  assert.equal(result.requestSnapshot.sign.length, 32);
});

test('非法输入被拒绝', async () => {
  await assert.rejects(() => forward({ url: 'ftp://example.com', method: 'GET' }), /只支持 http/);
  await assert.rejects(() => forward({ url: 'not-a-url', method: 'GET' }), /请求地址不合法/);
  await assert.rejects(() => forward({ url: `${base}/echo`, method: 'CONNECT' }), /不支持的请求方法/);
  await assert.rejects(
    () => forward({ url: `${base}/echo`, method: 'POST', body: 'x'.repeat(8 * 1024 * 1024 + 1) }),
    /请求体超过 8 MB/
  );
});

for (const api of APIS) {
  test(`本地真实HTTP兼容：${api.id} 的方法、报文、头和签名`, async () => {
    const dynamic = api.suffix.includes('{');
    const suffix = api.suffix.replace('{waybillCode}', 'JD-COMPAT-123');
    const result = await forward(jdPayload({
      apiId: api.id, method: api.method,
      urlBase: `${base}/${suffix}`,
      ...(dynamic ? { urlTemplate: `${base}/${api.suffix}` } : {}),
      body: api.requestBody ? api.sample : '{"ignored":true}'
    }));
    const echoed = JSON.parse(result.body);
    assert.equal(result.status, 200);
    assert.equal(echoed.method, api.method);
    assert.equal(echoed.body, api.requestBody ? api.sample.replace(/[\r\n]/g, '') : '');
    assert.equal(echoed.headers['x-jos-sign'], result.requestSnapshot.sign);
    assert.equal(echoed.headers['x-jos-app-secret'], undefined);
    assert.equal(echoed.headers['x-jos-access-token'], 'tok');
    if (dynamic) {
      assert.deepEqual(result.requestSnapshot.pathParams, [{ key: 'waybillCode', value: 'JD-COMPAT-123' }]);
      assert.ok(result.requestSnapshot.signString.includes('waybillCodeJD-COMPAT-123'));
    }
  });
}

test('HTTP转发在联网前拒绝尚未替换的动态路径', async () => {
  await assert.rejects(() => forward(jdPayload({ method: 'PATCH', urlBase: `${base}/waybills/{waybillCode}`, urlTemplate: `${base}/waybills/{waybillCode}` })), /替换/);
});
