import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeQueryEntries,
  buildUrlWithQuery,
  parseQueryRows,
  stripUrlQuery,
} from '../src/renderer/tools/jos-tester/query-params.js';

test('parseQueryRows decodes ASCII, Unicode, spaces, plus, and percent escapes', () => {
  assert.deepEqual(parseQueryRows('?ascii=hello&unicode=%E4%B8%AD%E6%96%87&space=a+b&plus=%2B&percent=%25'), [
    { key: 'ascii', value: 'hello', enabled: true },
    { key: 'unicode', value: '中文', enabled: true },
    { key: 'space', value: 'a b', enabled: true },
    { key: 'plus', value: '+', enabled: true },
    { key: 'percent', value: '%', enabled: true },
  ]);
});

test('parseQueryRows accepts query text without a leading question mark', () => {
  assert.deepEqual(parseQueryRows('scopeSet=consigneeInfo%2CbuyerRemark'), [
    { key: 'scopeSet', value: 'consigneeInfo,buyerRemark', enabled: true },
  ]);
});

test('parseQueryRows preserves empty values and bare keys as empty values', () => {
  assert.deepEqual(parseQueryRows('?key=&bare'), [
    { key: 'key', value: '', enabled: true },
    { key: 'bare', value: '', enabled: true },
  ]);
});

test('parseQueryRows returns an empty list for an empty query', () => {
  assert.deepEqual(parseQueryRows(''), []);
  assert.deepEqual(parseQueryRows('?'), []);
});

test('parseQueryRows rejects duplicate decoded keys with a readable Chinese error', () => {
  assert.throws(
    () => parseQueryRows('?id=1&id=2'),
    { message: /重复.*id/ },
  );
  assert.throws(
    () => parseQueryRows('?x=1&%78=2'),
    { message: /重复.*x/ },
  );
});

test('activeQueryEntries excludes ignored and malformed rows but keeps empty values', () => {
  assert.deepEqual(activeQueryEntries([
    { key: 'included', value: '', enabled: true },
    { key: 'ignored', value: 'secret', enabled: false },
    { key: '', value: 'no-key', enabled: true },
    { key: '   ', value: 'blank-key', enabled: true },
    { key: 'not-string-value', value: 42, enabled: true },
    { key: 'not-enabled', value: 'false', enabled: 'true' },
    null,
  ]), [
    { key: 'included', value: '' },
  ]);
});

test('buildUrlWithQuery replaces the existing query and preserves the URL path and fragment', () => {
  assert.equal(
    buildUrlWithQuery('https://example.test/orders/42?old=1#details', [
      { key: 'new', value: '2', enabled: true },
    ]),
    'https://example.test/orders/42?new=2#details',
  );
});

test('buildUrlWithQuery encodes ASCII, Unicode, spaces, plus, and percent for transport', () => {
  const result = buildUrlWithQuery('https://example.test/search', [
    { key: 'ascii', value: 'hello', enabled: true },
    { key: 'unicode', value: '中文', enabled: true },
    { key: 'space', value: 'a b', enabled: true },
    { key: 'plus', value: '+', enabled: true },
    { key: 'percent', value: '%', enabled: true },
  ]);

  assert.equal(
    result,
    'https://example.test/search?ascii=hello&unicode=%E4%B8%AD%E6%96%87&space=a+b&plus=%2B&percent=%25',
  );
  assert.deepEqual(
    [...new URL(result).searchParams.entries()],
    [
      ['ascii', 'hello'],
      ['unicode', '中文'],
      ['space', 'a b'],
      ['plus', '+'],
      ['percent', '%'],
    ],
  );
});

test('buildUrlWithQuery sends empty values as key= and omits ignored rows', () => {
  assert.equal(
    buildUrlWithQuery('https://example.test/path?old=value', [
      { key: 'empty', value: '', enabled: true },
      { key: 'ignored', value: 'omit me', enabled: false },
    ]),
    'https://example.test/path?empty=',
  );
});

test('buildUrlWithQuery does not leave a trailing question mark for an empty active list', () => {
  assert.equal(buildUrlWithQuery('https://example.test/path?old=1', []), 'https://example.test/path');
  assert.equal(buildUrlWithQuery('https://example.test/path?old=1', [
    { key: 'ignored', value: '1', enabled: false },
  ]), 'https://example.test/path');
});

test('buildUrlWithQuery rejects duplicate keys even when one row is ignored', () => {
  assert.throws(
    () => buildUrlWithQuery('https://example.test/path', [
      { key: 'duplicate', value: 'first', enabled: true },
      { key: 'duplicate', value: 'second', enabled: false },
    ]),
    { message: /重复.*duplicate/ },
  );
});

test('buildUrlWithQuery checks duplicate keys across every row, including empty keys', () => {
  assert.throws(
    () => buildUrlWithQuery('https://example.test/path', [
      { key: '', value: 'first', enabled: false },
      { key: '', value: 'second', enabled: false },
    ]),
    { message: /重复.*空 Key/ },
  );
});

test('buildUrlWithQuery rejects malformed or non-HTTP URLs with a Chinese error', () => {
  for (const url of ['', '/relative/path', 'not a URL', 'ftp://example.test/file']) {
    assert.throws(
      () => buildUrlWithQuery(url, []),
      { message: /请求地址.*(无效|支持)/ },
    );
  }
});

test('query helpers reject non-string query input and non-array rows', () => {
  assert.throws(() => parseQueryRows(null), { message: /查询参数必须是文本/ });
  assert.throws(() => activeQueryEntries(null), { message: /请求参数必须是数组/ });
  assert.throws(() => buildUrlWithQuery('https://example.test', null), { message: /请求参数必须是数组/ });
});

test('stripUrlQuery only retains a request path for local history', () => {
  assert.equal(
    stripUrlQuery('https://api-cn-pre.jd.com/rest/sp-order/v0/carriers?scopeSet=private-value#fragment'),
    'https://api-cn-pre.jd.com/rest/sp-order/v0/carriers',
  );
  assert.throws(() => stripUrlQuery('/relative/path?secret=value'), /请求地址无效/);
});
