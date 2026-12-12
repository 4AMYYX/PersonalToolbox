import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { prepareJdRequest } from '../src/main/signers/jd.js';

function headerRows({ timestamp = '1700000000000', controlType = 'timestamp13', secretEnabled = false, extras = [] } = {}) {
  return [
    { kind: 'token', key: 'X-JOS-Access-Token', value: 'token-1', enabled: true },
    { kind: 'appKey', key: 'X-JOS-App-Key', value: 'app-1', enabled: true },
    { kind: 'timestamp', key: 'X-JOS-Timestamp', value: timestamp, controlType, enabled: true },
    { kind: 'identity', key: 'X-JOS-Request-Identity', value: 'vender', enabled: true },
    { kind: 'secret', key: 'X-JOS-App-Secret', value: 'secret-1', enabled: secretEnabled },
    { kind: 'sign', key: 'X-JOS-Sign', value: '', enabled: true },
    { kind: 'signMethod', key: 'X-JOS-Sign-Method', value: 'md5', enabled: true },
    ...extras
  ];
}

function payload(overrides = {}) {
  return {
    platformId: 'jd-sp-api',
    apiId: 'postWaybill',
    method: 'POST',
    urlBase: 'https://api-cn-pre.jd.com/rest/test?old=discarded',
    headerRows: headerRows(),
    queryRows: [],
    contentType: 'application/json',
    body: '{\n  "ok": true\n}',
    sentAt: 1700000000000,
    ...overrides
  };
}

test('JD 签名排序只用于签名，URL 与 queryParams 保留编辑顺序', () => {
  const queryRows = [
    { key: 'z', value: '中文 空格+加号', enabled: true },
    { key: 'A', value: '', enabled: true },
    { key: 'ignored', value: 'skip', enabled: false }
  ];
  const request = prepareJdRequest(payload({ queryRows }));

  assert.deepEqual(request.queryParams, [
    { key: 'z', value: '中文 空格+加号' },
    { key: 'A', value: '' }
  ]);
  assert.equal(request.url, 'https://api-cn-pre.jd.com/rest/test?z=%E4%B8%AD%E6%96%87+%E7%A9%BA%E6%A0%BC%2B%E5%8A%A0%E5%8F%B7&A=');
  assert.deepEqual(request.sortedEntries.filter(({ source }) => source === 'query').map(({ key }) => key), ['A', 'z']);
  assert.ok(request.signString.includes('z中文 空格+加号'));
  assert.ok(!request.signString.includes('z%E4%B8%AD'));
  assert.equal(request.sign, crypto.createHash('md5').update(request.signString, 'utf8').digest('hex').toUpperCase());
});

test('无 Query 的经典签名向量保持一致', () => {
  const headers = [
    { kind: 'token', key: 'X-JOS-Access-Token', value: 'tok', enabled: true },
    { kind: 'appKey', key: 'X-JOS-App-Key', value: 'key', enabled: true },
    { kind: 'timestamp', key: 'X-JOS-Timestamp', value: '1700000000000', controlType: 'timestamp13', enabled: true },
    { kind: 'secret', key: 'X-JOS-App-Secret', value: 'sec', enabled: false }
  ];
  const request = prepareJdRequest(payload({ headerRows: headers, queryRows: [], body: '{"a":1}' }));
  assert.equal(request.signString, 'secX-JOS-Access-TokentokX-JOS-App-KeykeyX-JOS-Timestamp1700000000000body{"a":1}sec');
  assert.equal(request.sign, '3E467F0FD7033076272DA58434A871BA');
});

test('空白 Query 占位行不进入 URL、实际参数或签名', () => {
  const request = prepareJdRequest(payload({ queryRows: [
    { id: 'query-placeholder', key: '', value: '', enabled: false, isPlaceholder: true }
  ] }));
  assert.equal(request.url, 'https://api-cn-pre.jd.com/rest/test');
  assert.deepEqual(request.queryParams, []);
  assert.ok(!request.signString.includes('query-placeholder'));
});

test('Secret 只用于签名，固定平台头始终发送，标准 Content-Type 仅来自选择器', () => {
  const noSelectedType = prepareJdRequest(payload({ contentType: '' }));
  assert.equal(noSelectedType.headers['X-JOS-App-Secret'], undefined);
  assert.equal(noSelectedType.headers.Accept, 'application/json');
  assert.equal(noSelectedType.headers['X-JOS-Content-Type'], 'application/json; charset=utf-8');
  assert.equal(noSelectedType.headers['Content-Type'], undefined);
  assert.ok(noSelectedType.signString.startsWith('secret-1'));
  assert.ok(!noSelectedType.sortedEntries.some(({ key }) => /content-type|accept/i.test(key)));

  const selectedType = prepareJdRequest(payload({
    method: 'GET',
    contentType: 'application/custom',
    body: '{"ignored":true}',
    headerRows: headerRows({ secretEnabled: true, extras: [
      { kind: 'custom', key: 'Content-Type', value: 'text/plain', enabled: true }
    ] })
  }));
  assert.equal(selectedType.body, '');
  assert.equal(selectedType.headers['Content-Type'], 'application/custom');
  assert.equal(selectedType.headers['X-JOS-Content-Type'], 'application/json; charset=utf-8');
  assert.equal(selectedType.headers['X-JOS-App-Secret'], 'secret-1');
  assert.equal(selectedType.headers.Accept, 'application/json');
  assert.ok(!selectedType.sortedEntries.some(({ source }) => source === 'body'));
});

test('GET、HEAD、TRACE 不带 body，但始终生成 JOS 内容类型头', () => {
  for (const method of ['GET', 'HEAD', 'TRACE']) {
    const request = prepareJdRequest(payload({ method, body: '{"notSent":true}', contentType: '' }));
    assert.equal(request.body, '');
    assert.equal(request.headers['X-JOS-Content-Type'], 'application/json; charset=utf-8');
    assert.equal(request.headers['Content-Type'], undefined);
    assert.equal(request.headers.Accept, 'application/json');
    assert.ok(!request.signString.includes('notSent'));
  }
});

test('时间戳按 controlType 校验，标准格式必须是有效的北京时间日期时间', () => {
  for (const [controlType, timestamp] of [
    ['timestamp13', '1700000000000'],
    ['timestamp10', '1700000000'],
    ['standardTimestamp', '2024-02-29 23:59:59']
  ]) {
    assert.doesNotThrow(() => prepareJdRequest(payload({ headerRows: headerRows({ timestamp, controlType }) })));
  }

  for (const [controlType, timestamp] of [
    ['timestamp13', '17000000000'],
    ['timestamp10', '1700000000000'],
    ['standardTimestamp', '2023-02-29 12:00:00'],
    ['standardTimestamp', '2024-13-01 12:00:00'],
    ['standardTimestamp', '0000-01-01 00:00:00'],
    ['standardTimestamp', ' 2024-01-01 00:00:00 '],
    ['unknown', '1700000000000']
  ]) {
    assert.throws(() => prepareJdRequest(payload({ headerRows: headerRows({ timestamp, controlType }) })), /Timestamp 格式无效/);
  }
});

test('请求快照包含规定字段与 cURL，且不修改输入行顺序', () => {
  const queryRows = [{ key: 'second', value: '2', enabled: true }, { key: 'first', value: '1', enabled: true }];
  const originalRows = structuredClone(queryRows);
  const request = prepareJdRequest(payload({ queryRows }));
  assert.deepEqual(Object.keys(request), [
    'url', 'method', 'headers', 'queryParams', 'body', 'sign', 'signString', 'sortedEntries', 'secret', 'sentAt', 'curl'
  ]);
  assert.match(request.curl, /^curl --location --request POST/);
  assert.ok(request.curl.includes(`X-JOS-Sign: ${request.sign}`));
  assert.deepEqual(queryRows, originalRows);
});
