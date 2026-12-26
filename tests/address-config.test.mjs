import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADDRESS_CONFIG,
  getConfiguredApis,
  getConfiguredEnvironments,
  resolveAddressEnvironment,
  validateAddressConfig
} from '../src/platforms/jd-sp-api/renderer/address-config.js';

test('默认地址配置在打印数据后新增更新运单，并保留原有五个接口与网关', () => {
  assert.equal(validateAddressConfig(DEFAULT_ADDRESS_CONFIG), true);
  const apis = getConfiguredApis(DEFAULT_ADDRESS_CONFIG, 'jd-sp-api');
  assert.deepEqual(apis.map(({ id }) => id), [
    'postWaybill', 'batchPostWaybillPrintData', 'patchWaybill', 'listContractCarrierOutlets', 'listCarriers', 'listPrintTemplates'
  ]);
  assert.equal(apis.find(({ id }) => id === 'listCarriers').method, 'GET');
  assert.equal(apis.find(({ id }) => id === 'postWaybill').method, 'POST');
  assert.equal(apis.find(({ id }) => id === 'listCarriers').docsUrl.includes('apiId=100455'), true);
  assert.deepEqual(getConfiguredEnvironments(DEFAULT_ADDRESS_CONFIG, 'jd-sp-api').map(({ id }) => id), ['prod', 'pre']);
});

test('环境地址解析能匹配正式/预发、子路径和 Query，并拒绝未登记 host', () => {
  const prod = resolveAddressEnvironment(DEFAULT_ADDRESS_CONFIG, 'jd-sp-api', 'https://api-cn.jd.com/rest/sp-order/v0/carriers?scopeSet=all');
  assert.equal(prod.environmentId, 'prod');
  assert.equal(prod.suffix, 'sp-order/v0/carriers');
  assert.equal(prod.query, '?scopeSet=all');

  const pre = resolveAddressEnvironment(DEFAULT_ADDRESS_CONFIG, 'jd-sp-api', 'https://api-cn-pre.jd.com/rest/custom/path');
  assert.equal(pre.environmentId, 'pre');
  assert.equal(pre.suffix, 'custom/path');

  assert.equal(resolveAddressEnvironment(DEFAULT_ADDRESS_CONFIG, 'jd-sp-api', 'https://unknown.example/rest/api'), null);
});

test('更新运单重选清空报文，旧本地配置继承新默认，其他接口保留草稿行为', () => {
  const oldConfig = structuredClone(DEFAULT_ADDRESS_CONFIG);
  delete oldConfig.platforms['jd-sp-api'].apis.patchWaybill.resetBodyOnSelect;
  const apis = getConfiguredApis(oldConfig, 'jd-sp-api');
  assert.equal(apis.find(({ id }) => id === 'patchWaybill').resetBodyOnSelect, true);
  for (const id of ['postWaybill', 'batchPostWaybillPrintData', 'listContractCarrierOutlets', 'listCarriers', 'listPrintTemplates']) {
    assert.equal(apis.find((api) => api.id === id).resetBodyOnSelect, false);
  }
  oldConfig.platforms['jd-sp-api'].apis.patchWaybill.resetBodyOnSelect = false;
  assert.equal(getConfiguredApis(oldConfig, 'jd-sp-api').find(({ id }) => id === 'patchWaybill').resetBodyOnSelect, false);
  oldConfig.platforms['jd-sp-api'].apis.patchWaybill.resetBodyOnSelect = 'true';
  assert.throws(() => validateAddressConfig(oldConfig), /resetBodyOnSelect 必须是布尔值/);
});

test('地址配置允许新增平台和接口元数据，配置项直接驱动接口目录', () => {
  const config = structuredClone(DEFAULT_ADDRESS_CONFIG);
  config.platforms['jd-sp-api'].apis.getManifest = {
    name: '获取接口清单',
    method: 'GET',
    suffix: 'sp-order/v0/manifest',
    docsUrl: 'https://open.jd.com/v2/#/doc/api?apiId=200000&apiName=getManifest',
    sample: '{}',
    description: '读取接口清单',
    requestBody: false,
    requestBodyRequired: false,
    requestBodyMode: 'none',
    paramsLocation: 'query',
    supportsCustomMethod: true,
    supportsCustomSuffix: true
  };
  config.platforms['other-carrier'] = {
    name: '其他快递平台',
    baseUrls: { sandbox: { label: '沙箱', url: 'https://api.example.com/open', production: false } },
    apis: {
      queryOrder: { name: '查询订单', method: 'POST', suffix: 'orders/query', docsUrl: '', sample: '{}' }
    }
  };

  assert.equal(validateAddressConfig(config), true);
  assert.ok(getConfiguredApis(config, 'jd-sp-api').some(({ id }) => id === 'getManifest'));
  const other = resolveAddressEnvironment(config, 'other-carrier', 'https://api.example.com/open/orders/query');
  assert.equal(other.environmentId, 'sandbox');
  assert.equal(other.suffix, 'orders/query');
});

test('地址配置拒绝非 HTTPS、错误后缀和无效方法', () => {
  const badUrl = structuredClone(DEFAULT_ADDRESS_CONFIG);
  badUrl.platforms['jd-sp-api'].baseUrls.pre.url = 'http://api-cn-pre.jd.com/rest';
  assert.throws(() => validateAddressConfig(badUrl), /只允许 HTTPS/);

  const badSuffix = structuredClone(DEFAULT_ADDRESS_CONFIG);
  badSuffix.platforms['jd-sp-api'].apis.listCarriers.suffix = 'sp-order/v0/carriers?scopeSet=all';
  assert.throws(() => validateAddressConfig(badSuffix), /不能包含 Query/);

  const badMethod = structuredClone(DEFAULT_ADDRESS_CONFIG);
  badMethod.platforms['jd-sp-api'].apis.listCarriers.method = 'FETCH';
  assert.throws(() => validateAddressConfig(badMethod), /HTTP 方法/);
});
