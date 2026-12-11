import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequestSnapshot } from '../src/renderer/tools/jos-tester/request-builder.js';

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
  method: 'POST',
  url: 'https://api-cn-pre.jd.com/rest/sp-order/v0/carriers',
  headerRows: headers(),
  queryRows: [],
  body: '{"ok":true}',
  sentAt: 1700000000000
};

test('请求快照使用固定时间戳生成签名，默认不发送 App-Secret', () => {
  const first = buildRequestSnapshot(base);
  const second = buildRequestSnapshot(base);

  assert.equal(first.timestamp, '1700000000000');
  assert.equal(first.sign, second.sign);
  assert.equal(first.headers['X-JOS-App-Secret'], undefined);
  assert.equal(first.headers['X-JOS-Sign'], first.sign);
  assert.equal(first.headers['X-JOS-Request-Identity'], 'vender');
  assert.equal(first.headers['X-Trace'], 'trace-value');
  assert.equal(first.headers.Accept, 'application/json');
  assert.equal(first.headers['Content-Type'], 'application/json');
});

test('忽略的自定义请求头不发送，Secret 只在用户取消忽略后发送且不参与签名参数排序', () => {
  const ignored = buildRequestSnapshot({
    ...base,
    headerRows: headers({ rows: [{ id: 'skip', kind: 'custom', key: 'X-Skip', value: 'no', enabled: false }] })
  });
  assert.equal(ignored.headers['X-Skip'], undefined);
  assert.ok(!ignored.signString.includes('X-Skip'));

  const includeSecret = headers({ id: 'secret', patch: { enabled: true } });
  const sent = buildRequestSnapshot({ ...base, headerRows: includeSecret });
  assert.equal(sent.headers['X-JOS-App-Secret'], 'secret-1');
  assert.ok(!sent.sortedEntries.some(({ key }) => key === 'X-JOS-App-Secret'));
});

test('Query 只发送和签名启用项，保留空值並按原逻辑值签名', () => {
  const snapshot = buildRequestSnapshot({
    ...base,
    queryRows: [
      { key: 'scopeSet', value: '中文 空格+加号', enabled: true },
      { key: 'empty', value: '', enabled: true },
      { key: 'ignored', value: 'omit', enabled: false }
    ]
  });

  assert.equal(snapshot.url, 'https://api-cn-pre.jd.com/rest/sp-order/v0/carriers?scopeSet=%E4%B8%AD%E6%96%87+%E7%A9%BA%E6%A0%BC%2B%E5%8A%A0%E5%8F%B7&empty=');
  assert.deepEqual(snapshot.queryParams, [
    { key: 'scopeSet', value: '中文 空格+加号' },
    { key: 'empty', value: '' }
  ]);
  assert.ok(snapshot.signString.includes('scopeSet中文 空格+加号'));
  assert.ok(snapshot.signString.includes('empty'));
  assert.ok(!snapshot.signString.includes('ignored'));
});

test('GET 请求不发送 Body 或 Content-Type，但 Query 参与签名', () => {
  const snapshot = buildRequestSnapshot({
    ...base,
    method: 'GET',
    queryRows: [{ key: 'id', value: '9', enabled: true }]
  });
  assert.equal(snapshot.body, '');
  assert.equal(snapshot.headers['Content-Type'], undefined);
  assert.equal(snapshot.headers['X-JOS-Content-Type'], undefined);
  assert.ok(snapshot.signString.includes('id9'));
  assert.ok(!snapshot.signString.includes('body'));
});

test('快照不会修改表格行或原始报文', () => {
  const rowCopy = structuredClone(base.headerRows);
  const queryCopy = [{ key: 'q', value: 'before', enabled: true }];
  const querySnapshot = structuredClone(queryCopy);
  buildRequestSnapshot({ ...base, queryRows: queryCopy });
  assert.deepEqual(base.headerRows, rowCopy);
  assert.deepEqual(queryCopy, querySnapshot);
  assert.equal(base.body, '{"ok":true}');
});

test('阻止凭证缺失、错误时间戳、重复请求头和重复 Query Key', () => {
  for (const [input, pattern] of [
    [{ ...base, headerRows: headers({ id: 'token', patch: { value: '' } }) }, /X-JOS-Access-Token/],
    [{ ...base, headerRows: headers({ id: 'timestamp', patch: { value: '123' } }) }, /13 位/],
    [{ ...base, headerRows: headers({ rows: [{ id: 'duplicate', kind: 'custom', key: 'x-trace', value: 'dup', enabled: true }] }) }, /重复名称/],
    [{ ...base, queryRows: [{ key: 'id', value: '1', enabled: true }, { key: 'id', value: '2', enabled: false }] }, /重复.*id/],
    [{ ...base, queryRows: [{ key: '', value: '1', enabled: true }] }, /缺少名称/]
  ]) {
    assert.throws(() => buildRequestSnapshot(input), pattern);
  }
});
