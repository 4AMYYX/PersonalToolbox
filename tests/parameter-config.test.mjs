import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_JOS_PARAMETER_CONFIG,
  resolveJosApiParameterConfig,
  validateJosParameterConfig
} from '../src/renderer/tools/jos-tester/parameter-config.js';

test('默认 JD 配置保留隐藏 Accept、13 位自动时间戳和验签输出行', () => {
  const config = DEFAULT_JOS_PARAMETER_CONFIG.platforms['jd-sp-api'];
  const accept = config.defaultHeaders.find((row) => row.fieldId === 'accept');
  const timestamp = config.defaultHeaders.find((row) => row.fieldId === 'timestamp');
  const sign = config.defaultHeaders.find((row) => row.fieldId === 'sign');

  assert.equal(validateJosParameterConfig(DEFAULT_JOS_PARAMETER_CONFIG), true);
  assert.deepEqual(config.authorizationFieldIds, ['appKey', 'token', 'secret']);
  assert.equal(accept.visible, false);
  assert.equal(accept.signable, false);
  assert.equal(timestamp.controlType, 'timestamp13');
  assert.equal(timestamp.autoByDefault, true);
  assert.equal(sign.isSignatureField, true);
});

test('授权字段列表必须与可编辑的 App-Key、Token、Secret 系统行一致', () => {
  const missingField = structuredClone(DEFAULT_JOS_PARAMETER_CONFIG);
  missingField.platforms['jd-sp-api'].authorizationFieldIds = ['appKey', 'token'];
  assert.throws(() => validateJosParameterConfig(missingField), /必须且只能包含 appKey、token、secret/);

  const lockedSecret = structuredClone(DEFAULT_JOS_PARAMETER_CONFIG);
  lockedSecret.platforms['jd-sp-api'].defaultHeaders.find((row) => row.fieldId === 'secret').editable = false;
  assert.throws(() => validateJosParameterConfig(lockedSecret), /授权字段 secret 必须存在且可编辑/);
});

test('五个接口使用各自的默认 Query 和 Content-Type', () => {
  const expected = {
    postWaybill: [],
    batchPostWaybillPrintData: [],
    listContractCarrierOutlets: [['scopeSet', 'all']],
    listCarriers: [['scopeSet', 'all']],
    listPrintTemplates: [['providerCode', ''], ['templateType', '']]
  };
  for (const [apiId, rows] of Object.entries(expected)) {
    const resolved = resolveJosApiParameterConfig(DEFAULT_JOS_PARAMETER_CONFIG, apiId);
    assert.deepEqual(resolved.authorizationFieldIds, ['appKey', 'token', 'secret']);
    assert.deepEqual(resolved.queryConfig.map(({ key, defaultValue }) => [key, defaultValue]), rows);
    assert.equal(resolved.contentType, 'application/json');
  }
});

test('Accept 不能显示或参与签名，必需系统请求头缺失时拒绝配置', () => {
  const shownAccept = structuredClone(DEFAULT_JOS_PARAMETER_CONFIG);
  shownAccept.platforms['jd-sp-api'].defaultHeaders.find((row) => row.fieldId === 'accept').visible = true;
  assert.throws(() => validateJosParameterConfig(shownAccept), /Accept 必须设置 visible:false/);

  const signedAccept = structuredClone(DEFAULT_JOS_PARAMETER_CONFIG);
  signedAccept.platforms['jd-sp-api'].defaultHeaders.find((row) => row.fieldId === 'accept').signable = true;
  assert.throws(() => validateJosParameterConfig(signedAccept), /Accept 必须设置 signable:false/);

  const missingSign = structuredClone(DEFAULT_JOS_PARAMETER_CONFIG);
  missingSign.platforms['jd-sp-api'].defaultHeaders = missingSign.platforms['jd-sp-api'].defaultHeaders
    .filter((row) => row.fieldId !== 'sign');
  assert.throws(() => validateJosParameterConfig(missingSign), /缺少系统请求头 sign/);
});

test('时间戳模式必须匹配时间戳控件，multipart 暂时不可设为默认值', () => {
  const badTimestamp = structuredClone(DEFAULT_JOS_PARAMETER_CONFIG);
  const timestamp = badTimestamp.platforms['jd-sp-api'].defaultHeaders.find((row) => row.fieldId === 'timestamp');
  timestamp.controlType = 'input';
  assert.throws(() => validateJosParameterConfig(badTimestamp), /timestampMode 仅适用于时间戳控件|autoByDefault 仅适用于时间戳控件/);

  const badType = structuredClone(DEFAULT_JOS_PARAMETER_CONFIG);
  badType.platforms['jd-sp-api'].contentType = 'multipart/form-data';
  assert.throws(() => validateJosParameterConfig(badType), /multipart 暂不可用/);
});

test('接口级请求头完整替换平台默认头并把自定义头放在系统头之后', () => {
  const config = structuredClone(DEFAULT_JOS_PARAMETER_CONFIG);
  const platform = config.platforms['jd-sp-api'];
  const system = platform.defaultHeaders.map((row) => ({ ...row }));
  config.platforms['jd-sp-api'].apis.listCarriers = {
    headerConfig: [
      ...system,
      {
        key: 'X-Partner-Region', controlType: 'input', options: [], defaultValue: 'north',
        editable: true, required: false, deletable: true, ignoreByDefault: false,
        timestampMode: null, autoByDefault: false, isSignatureField: false,
        signable: false, visible: true, order: 1
      }
    ],
    queryConfig: [],
    contentType: ''
  };
  const resolved = resolveJosApiParameterConfig(config, 'listCarriers');
  assert.equal(resolved.headerConfig.at(-1).key, 'X-Partner-Region');
  assert.equal(resolved.contentType, '');
});
