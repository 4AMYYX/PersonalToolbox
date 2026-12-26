import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { prepareJdRequest } from '../src/main/signers/jd.js';
import { signRequest } from '../src/platforms/jd-sp-api/renderer/signing.js';
import { buildRequestPayload } from '../src/renderer/tools/jos-tester/request-builder.js';

export function pathPayload(extra = {}) {
  return {
    platformId: 'jd-sp-api', apiId: 'anyNewApi', method: 'PATCH',
    urlTemplate: 'https://example.com/orders/{orderId}/waybills/{waybillCode}',
    urlBase: 'https://example.com/orders/订单%2B1/waybills/JD123',
    headerRows: [
      { kind: 'token', key: 'X-JOS-Access-Token', value: 'tok', enabled: true },
      { kind: 'appKey', key: 'X-JOS-App-Key', value: 'key', enabled: true },
      { kind: 'timestamp', key: 'X-JOS-Timestamp', value: '1700000000000', enabled: true },
      { kind: 'secret', key: 'X-JOS-App-Secret', value: 'sec', enabled: false }
    ],
    queryRows: [{ key: 'scopeSet', value: 'all', enabled: true }, { key: 'A', value: 'first', enabled: true }],
    body: '{\n"sceneType":1\n}', contentType: 'application/json', ...extra
  };
}

test('路径参数与 body、Query、固定头统一排序，MD5 对照独立已知原文', () => {
  const input = pathPayload();
  const before = structuredClone(input);
  const result = prepareJdRequest(input);
  const expected = 'secAfirstX-JOS-Access-TokentokX-JOS-App-KeykeyX-JOS-Timestamp1700000000000body{"sceneType":1}orderId订单+1scopeSetallwaybillCodeJD123sec';
  assert.equal(result.signString, expected);
  assert.equal(result.sign, crypto.createHash('md5').update(expected).digest('hex').toUpperCase());
  assert.deepEqual(result.sortedEntries.map(({ key }) => key), ['A', 'X-JOS-Access-Token', 'X-JOS-App-Key', 'X-JOS-Timestamp', 'body', 'orderId', 'scopeSet', 'waybillCode']);
  assert.equal(result.url, 'https://example.com/orders/%E8%AE%A2%E5%8D%95%2B1/waybills/JD123?scopeSet=all&A=first');
  assert.equal(result.headers.waybillCode, undefined);
  assert.ok(!new URL(result.url).searchParams.has('waybillCode'));
  assert.deepEqual(input, before);
  assert.notEqual(prepareJdRequest(pathPayload({ urlBase: input.urlBase.replace('JD123', 'JD456') })).sign, result.sign);
  assert.equal(signRequest({ secret: 'sec', token: 'tok', appKey: 'key', method: 'PATCH', body: input.body, queryParams: result.queryParams, pathParams: result.pathParams }, 1700000000000).sign, result.sign);
});

test('渲染载荷保留模板，前后端均拒绝占位符，主进程独立提取真实值', () => {
  const input = pathPayload();
  assert.equal(buildRequestPayload(input).urlTemplate, input.urlTemplate);
  for (const urlBase of [input.urlTemplate, input.urlTemplate.replaceAll('{', '%7B').replaceAll('}', '%7D'), 'https://example.com/orders/1/waybills/']) {
    assert.throws(() => buildRequestPayload(pathPayload({ urlBase })));
    assert.throws(() => prepareJdRequest(pathPayload({ urlBase })));
  }
  const result = prepareJdRequest(pathPayload({ pathParams: [{ key: 'waybillCode', value: 'forged' }] }));
  assert.ok(!result.signString.includes('forged'));
});

test('同名路径与 Query 或固定字段不允许产生歧义签名', () => {
  assert.throws(() => prepareJdRequest(pathPayload({ queryRows: [{ key: 'waybillCode', value: 'other', enabled: true }] })), /重复/);
});

test('多路径参数在 GET、HEAD、TRACE 下参与签名且不签署 body', () => {
  for (const method of ['GET', 'HEAD', 'TRACE']) {
    const request = prepareJdRequest(pathPayload({ method }));
    assert.equal(request.body, '');
    assert.equal(request.sortedEntries.filter(({ source }) => source === 'path').length, 2);
    assert.equal(request.sortedEntries.some(({ source }) => source === 'body'), false);
  }
});
