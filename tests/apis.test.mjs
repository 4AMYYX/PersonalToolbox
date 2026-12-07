import test from 'node:test';
import assert from 'node:assert/strict';
import { APIS, DOMAINS, METHODS, getApi } from '../src/renderer/tools/jos-tester/apis.js';

test('接口目录结构合法', () => {
  assert.ok(APIS.length >= 2);
  const ids = new Set();
  for (const api of APIS) {
    assert.match(api.id, /^[a-zA-Z][a-zA-Z0-9]*$/);
    assert.ok(!ids.has(api.id), `接口 id 重复：${api.id}`);
    ids.add(api.id);
    assert.ok(api.name);
    assert.ok(METHODS.includes(api.method));
    assert.ok(api.suffix);
    assert.doesNotThrow(() => JSON.parse(api.sample), `${api.id} 示例报文不是合法 JSON`);
  }
});

test('域名配置', () => {
  assert.deepEqual(Object.keys(DOMAINS), ['prod', 'pre']);
  for (const domain of Object.values(DOMAINS)) {
    assert.match(domain.url, /^https:\/\/api-cn/);
  }
});

test('未知接口回退到第一个', () => {
  assert.equal(getApi('not-exist').id, APIS[0].id);
});
