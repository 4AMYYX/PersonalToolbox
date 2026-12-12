import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequestPayload } from '../src/renderer/tools/jos-tester/request-builder.js';

function headers(overrides = {}) {
  return [
    { id: 'token', kind: 'token', key: 'X-JOS-Access-Token', value: 'token-1', enabled: true, required: true },
    { id: 'app-key', kind: 'appKey', key: 'X-JOS-App-Key', value: 'app-1', enabled: true, required: true },
    { id: 'timestamp', kind: 'timestamp', key: 'X-JOS-Timestamp', value: '1700000000000', enabled: true, required: true },
    { id: 'identity', kind: 'identity', key: 'X-JOS-Request-Identity', value: 'vender', enabled: true, required: true },
    { id: 'secret', kind: 'secret', key: 'X-JOS-App-Secret', value: 'secret-1', enabled: false },
    { id: 'sign', kind: 'sign', key: 'X-JOS-Sign', value: '', enabled: true, required: true },
    { id: 'sign-method', kind: 'signMethod', key: 'X-JOS-Sign-Method', value: 'md5', enabled: true, required: true },
    { id: 'custom', kind: 'custom', key: 'X-Trace', value: 'trace-value', enabled: true },
    ...overrides.rows || []
  ].map((row) => row.id === overrides.id ? { ...row, ...overrides.patch } : row);
}

const base = {
  apiId: 'postWaybill',
  method: 'POST',
  urlBase: 'https://api-cn-pre.jd.com/rest/sp-order/v0/carriers',
  headerRows: headers(),
  queryRows: [],
  contentType: 'application/json',
  body: '{\n  "ok": true\n}',
  sentAt: 1700000000000
};

test('构建发往主进程的原始载荷，不在渲染进程签名或编码', () => {
  const payload = buildRequestPayload(base);
  assert.deepEqual(Object.keys(payload), [
    'platformId', 'apiId', 'method', 'urlBase', 'headerRows', 'queryRows', 'contentType', 'body', 'sentAt'
  ]);
  assert.equal(payload.platformId, 'jd-sp-api');
  assert.equal(payload.apiId, 'postWaybill');
  assert.equal(payload.urlBase, base.urlBase);
  assert.equal(payload.headerRows[0].value, 'token-1');
  assert.equal(payload.body, base.body);
  assert.deepEqual(payload.queryRows, []);
  assert.equal(payload.sign, undefined);
  assert.equal(payload.url, undefined);
});
test('复制而不重排或修改请求头和 Query 行', () => {
  const headerRows = headers();
  const queryRows = [
    { id: 'last', key: 'z', value: '中文 空格+加号', enabled: true },
    { id: 'first', key: 'A', value: '', enabled: true },
    { id: 'ignored', key: 'skip', value: 'no', enabled: false }
  ];
  const originalHeaders = structuredClone(headerRows);
  const originalQuery = structuredClone(queryRows);
  const payload = buildRequestPayload({ ...base, headerRows, queryRows });

  assert.deepEqual(payload.headerRows, originalHeaders);
  assert.deepEqual(payload.queryRows, originalQuery);
  assert.notEqual(payload.headerRows, headerRows);
  assert.notEqual(payload.queryRows, queryRows);
  assert.deepEqual(headerRows, originalHeaders);
  assert.deepEqual(queryRows, originalQuery);
});

test('空 Query 占位行可进入请求载荷，但不会被误认为缺名的启用参数', () => {
  const placeholder = {
    id: 'query-placeholder', kind: 'custom', key: '', value: '', enabled: false,
    deletable: false, isPlaceholder: true
  };
  const payload = buildRequestPayload({ ...base, queryRows: [placeholder] });
  assert.deepEqual(payload.queryRows, [placeholder]);
});

test('验证凭据、时间戳、重复请求头和 Query 名称', () => {
  for (const [input, pattern] of [
    [{ ...base, headerRows: headers({ id: 'token', patch: { value: '' } }) }, /X-JOS-Access-Token/],
    [{ ...base, headerRows: headers({ id: 'timestamp', patch: { value: '123' } }) }, /Timestamp 格式无效/],
    [{ ...base, headerRows: headers({ rows: [{ id: 'duplicate', kind: 'custom', key: 'x-trace', value: 'dup', enabled: true }] }) }, /重复名称/],
    [{ ...base, queryRows: [{ key: 'id', value: '1', enabled: true }, { key: 'id', value: '2', enabled: false }] }, /重复.*id/],
    [{ ...base, queryRows: [{ key: '', value: '1', enabled: true }] }, /缺少名称/]
  ]) {
    assert.throws(() => buildRequestPayload(input), pattern);
  }
});

test('时间戳格式跟随 timestamp 行的 controlType，且 contentType 空值原样传递', () => {
  for (const [controlType, value] of [
    ['timestamp13', '1700000000000'],
    ['timestamp10', '1700000000'],
    ['standardTimestamp', '2024-02-29 12:30:45']
  ]) {
    const rows = headers({ id: 'timestamp', patch: { controlType, value } });
    assert.equal(buildRequestPayload({ ...base, headerRows: rows }).headerRows.find((row) => row.kind === 'timestamp').controlType, controlType);
  }
  assert.throws(() => buildRequestPayload({
    ...base,
    headerRows: headers({ id: 'timestamp', patch: { controlType: 'standardTimestamp', value: '2023-02-29 12:30:45' } })
  }), /Timestamp 格式无效/);

  assert.equal(buildRequestPayload({ ...base, contentType: '' }).contentType, '');
  assert.equal(buildRequestPayload({ ...base, contentType: undefined }).contentType, '');
});
