import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPathParameters, resolvePathTemplate, displayPathPlaceholders, getPathParameterFields, fillPathParameters } from '../src/shared/path-parameters.js';
import { upgradeJdCatalog } from '../src/platforms/jd-sp-api/catalog-upgrade.js';
import { DEFAULT_ADDRESS_CONFIG } from '../src/platforms/jd-sp-api/renderer/address-config.js';

test('填写框字段从模板提取，已填写值回显，编码和空占位符显示空输入', () => {
  const template = 'https://example.com/orders/{orderId}/items/{itemId}';
  assert.deepEqual(getPathParameterFields(template, 'https://example.com/orders/ORDER-1/items/%7BitemId%7D'), [{ key: 'orderId', value: 'ORDER-1' }, { key: 'itemId', value: '' }]);
  assert.deepEqual(getPathParameterFields(template, 'https://example.com/orders/ORDER-1/items/'), [{ key: 'orderId', value: 'ORDER-1' }, { key: 'itemId', value: '' }]);
  assert.deepEqual(getPathParameterFields('/a/{custom_name}', 'https://example.com/a/{custom_name}'), [{ key: 'custom_name', value: '' }]);
});

test('填写后只替换模板路径段，保留环境、静态路径、Query与片段编码', () => {
  const template = 'https://example.com/orders/{orderId}/items/{itemId}';
  const address = 'https://api.example.com/orders/ORDER-1/items/{itemId}?scopeSet=a%2Bb&literal=%7BitemId%7D#keep';
  const values = [{ key: 'orderId', value: 'ORDER-1' }, { key: 'itemId', value: '中文 A+B' }];
  const filled = fillPathParameters(template, address, values);
  assert.equal(filled, 'https://api.example.com/orders/ORDER-1/items/%E4%B8%AD%E6%96%87%20A%2BB?scopeSet=a%2Bb&literal=%7BitemId%7D#keep');
  assert.deepEqual(extractPathParameters(template, filled), values);
  assert.ok(address.includes('{itemId}'));
});

for (const value of ['', '  ', '{JD123}', 'A/B', 'A\\B', '.', '..', 'A\nB']) {
  test(`填写框拒绝无效值：${JSON.stringify(value)}`, () => {
    assert.throws(() => fillPathParameters('/a/{anyField}', 'https://example.com/a/{anyField}', [{ key: 'anyField', value }]), /anyField/);
  });
}

test('表单解析允许未填写参数而发送解析仍拒绝，通用地址也能保留原字段名', () => {
  const args = { template: 'https://example.com/orders/{orderId}', url: 'https://example.com/orders/{orderId}' };
  assert.throws(() => resolvePathTemplate(args));
  assert.equal(resolvePathTemplate({ ...args, allowUnresolved: true }), args.template);
  const url = 'https://example.com/custom/{someOtherCode}?q=keep';
  const template = resolvePathTemplate({ url, allowUnresolved: true });
  const filled = fillPathParameters(template, url, [{ key: 'someOtherCode', value: 'VALUE-1' }]);
  assert.deepEqual(extractPathParameters(template, filled), [{ key: 'someOtherCode', value: 'VALUE-1' }]);
  assert.throws(() => getPathParameterFields('/orders/{id}', 'https://example.com/wrong/{id}'), /不匹配/);
});

test('地址与后缀统一显示花括号，占位符大小写编码均可识别', () => {
  assert.equal(displayPathPlaceholders('sp-order/v0/waybills/%7BwaybillCode%7D'), 'sp-order/v0/waybills/{waybillCode}');
  assert.equal(displayPathPlaceholders('https://example.com/%7borderId%7d/%7BitemId%7D'), 'https://example.com/{orderId}/{itemId}');
  assert.equal(displayPathPlaceholders('sp-order/v0/waybills/{waybillCode}'), 'sp-order/v0/waybills/{waybillCode}');
});

test('显示转换不改动实际路径值、Query或片段的编码，真实运单号原样保留', () => {
  const suffix = 'sp-order/v0/waybills/JD%2B123%20A?query=%7Bvalue%7D#%7Bfragment%7D';
  assert.equal(displayPathPlaceholders(suffix), suffix);
  assert.equal(displayPathPlaceholders('/%7Bid%7D?query=%7Bvalue%7D#%7Bfragment%7D'), '/{id}?query=%7Bvalue%7D#%7Bfragment%7D');
  assert.equal(displayPathPlaceholders('sp-order/v0/waybills/JD123'), 'sp-order/v0/waybills/JD123');
});

test('通用模板提取单个、多参数，保持路径中声明顺序及原始逻辑值', () => {
  assert.deepEqual(extractPathParameters('/rest/waybills/{waybillCode}', 'https://example.com/rest/waybills/JD123'), [{ key: 'waybillCode', value: 'JD123' }]);
  assert.deepEqual(extractPathParameters('/orders/{orderId}/items/{itemId}', 'https://example.com/orders/中文/items/A%2BB%20C?ignored=1'), [
    { key: 'orderId', value: '中文' }, { key: 'itemId', value: 'A+B C' }
  ]);
});

for (const value of ['{code}', '%7Bcode%7D', '', '%20', '%2F', '%5C', '%00', '%E0%A4%A']) {
  test(`路径参数无效值阻止发送：${value || '(空)'}`, () => {
    assert.throws(() => extractPathParameters('/a/{code}', `https://example.com/a/${value}`), /路径参数|路径|编码/);
  });
}

test('模板静态部分按字面匹配，拒绝错误层级、重复字段和非独立占位段', () => {
  assert.deepEqual(extractPathParameters('/a.v0/{id}', 'https://example.com/a.v0/123'), [{ key: 'id', value: '123' }]);
  for (const [template, actual] of [
    ['/a.v0/{id}', '/axv0/123'], ['/a/{id}', '/a/one/two'],
    ['/a/{id}/{id}', '/a/1/1'], ['/a/prefix-{id}', '/a/prefix-123']
  ]) assert.throws(() => extractPathParameters(template, `https://example.com${actual}`));
});

test('无动态模板的旧地址正常通过，未知模板也拦截未替换的占位符', () => {
  assert.deepEqual(extractPathParameters('', 'https://example.com/static?q=value'), []);
  assert.throws(() => extractPathParameters('', 'https://example.com/{unknown}'), /替换/);
});

test('通用请求唯一匹配动态模板，歧义时拒绝猜测，选中模板后不可绕过', () => {
  const candidates = ['/a/{orderId}', '/b/{itemId}'];
  assert.equal(resolvePathTemplate({ url: 'https://example.com/a/123', candidates }), '/a/{orderId}');
  assert.equal(resolvePathTemplate({ url: 'https://example.com/static', candidates }), '');
  assert.throws(() => resolvePathTemplate({ url: 'https://example.com/a/123', candidates: ['/a/{one}', '/a/{two}'] }), /多个/);
  assert.throws(() => resolvePathTemplate({ template: '/a/{id}', url: 'https://example.com/b/123' }), /不匹配/);
});

test('旧用户目录增量加入新选项，保留环境、自定义接口、草稿、授权配置，幂等升级', () => {
  const settings = { theme: 'dark', jos: { addressConfig: structuredClone(DEFAULT_ADDRESS_CONFIG), drafts: { postWaybill: { body: 'keep' } }, parameterConfig: { custom: 'keep' } } };
  delete settings.jos.addressConfig.platforms['jd-sp-api'].apis.patchWaybill;
  settings.jos.addressConfig.platforms['jd-sp-api'].apis.custom = { name: '自定义' };
  const before = structuredClone(settings);
  const next = upgradeJdCatalog(settings);
  assert.deepEqual(settings, before);
  const ids = Object.keys(next.jos.addressConfig.platforms['jd-sp-api'].apis);
  assert.equal(ids.indexOf('patchWaybill'), ids.indexOf('batchPostWaybillPrintData') + 1);
  assert.deepEqual(next.jos.drafts, before.jos.drafts);
  assert.deepEqual(next.jos.parameterConfig, before.jos.parameterConfig);
  assert.deepEqual(next.jos.addressConfig.platforms['jd-sp-api'].apis.custom, { name: '自定义' });
  assert.equal(upgradeJdCatalog(next), next);
  const existing = structuredClone(before);
  existing.jos.addressConfig.platforms['jd-sp-api'].apis.patchWaybill = { name: '用户已配置' };
  assert.equal(upgradeJdCatalog(existing).jos.addressConfig.platforms['jd-sp-api'].apis.patchWaybill.name, '用户已配置');
});
