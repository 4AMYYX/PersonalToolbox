import test from 'node:test';
import assert from 'node:assert/strict';
import { APIS, DOMAINS, METHODS, getApi } from '../src/renderer/tools/jos-tester/apis.js';

const REQUIRED_SP_API_IDS = [
  'postWaybill',
  'batchPostWaybillPrintData',
  'listContractCarrierOutlets',
  'listCarriers',
  'listPrintTemplates'
];

test('接口目录结构合法', () => {
  assert.ok(APIS.length >= REQUIRED_SP_API_IDS.length, `至少需要 ${REQUIRED_SP_API_IDS.length} 个 SP-API 接口`);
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
  for (const id of REQUIRED_SP_API_IDS) {
    assert.ok(ids.has(id), `缺少必需的 SP-API 接口：${id}`);
  }
});

test('域名配置', () => {
  assert.deepEqual(Object.keys(DOMAINS), ['prod', 'pre']);
  assert.equal(DOMAINS.pre.url, 'https://api-cn-pre.jd.com/rest');
  assert.equal(DOMAINS.prod.url, 'https://api-cn.jd.com/rest');
});

test('空接口或未知接口不伪装成第一个接口', () => {
  assert.equal(getApi('')?.id, undefined);
  assert.equal(getApi('not-exist')?.id, undefined);
});
