import addressJson from '../address-config.json' with { type: 'json' };
import { PLATFORM_ID, SYSTEM_KEYS, ALGORITHMS, validateRequest } from '../protocol.js';
import { JD_MALL_LOGO } from '../../common/renderer/brand-assets.js';
import { validateAddressConfig, getAddressPlatform, getConfiguredApis, getConfiguredEnvironments, resolveEnvironmentAddress } from '../../jd-sp-api/renderer/address-config.js';

const defaults = { schemaVersion: 1 };
const authFields = [
  { id: 'token', key: 'access_token', label: 'Access Token' },
  { id: 'appKey', key: 'app_key', label: 'App Key' },
  { id: 'secret', key: 'secret', label: 'Secret' }
];
const apiConfig = addressJson.platforms[PLATFORM_ID].apis;
const row = (fieldId, options = {}) => ({
  fieldId, key: SYSTEM_KEYS[fieldId], defaultValue: '', editable: true, required: false,
  deletable: false, visible: true, ignoreAllowed: false, ignoreByDefault: false,
  controlType: 'input', options: [], ...options
});
const custom = { controlType: 'input', editable: true, deletable: true, visible: true, ignoreByDefault: false, signable: false };
function resolve(_config, apiId) {
  return {
    headerConfig: [],
    queryConfig: [
      row('lopDn', { defaultValue: apiConfig[apiId]?.lopDn || '', required: true }),
      row('token', { required: true }), row('appKey', { required: true }),
      row('path', { editable: false, ignoreByDefault: true }),
      row('body', { editable: false, ignoreByDefault: true }),
      row('timestamp', { controlType: 'standardTimestamp', autoByDefault: true, required: true }),
      row('version', { defaultValue: '2.0', editable: false }),
      row('algorithm', { controlType: 'select', defaultValue: 'md5-salt', options: ALGORITHMS.map((value) => ({ value, label: value === 'md5-salt' ? 'MD5（md5-salt）' : value })) }),
      row('sign', { editable: false }), row('secret', { required: true, ignoreByDefault: true })
    ],
    authorizationFieldIds: ['appKey', 'token', 'secret'],
    contentType: 'application/json',
    customRowDefaults: { header: { ...custom }, query: { ...custom } }
  };
}
const readValues = (rows = []) => Object.fromEntries(authFields.map(({ id, key }) => [id, String(rows.find((row) => row.fieldId === id || row.key === key)?.value ?? '')]));
export const jdLogisticsCloudPlatform = Object.freeze({
  id: PLATFORM_ID, name: '京东物流云平台', brandMark: 'JDL',
  logoUrl: JD_MALL_LOGO.url, logoSource: JD_MALL_LOGO.source,
  normalizeSuffix: (value) => value ? '/' + String(value).replace(/^\/+/, '') : '',
  validateRequestPayload: validateRequest,
  effectiveBody: (body) => String(body ?? ''),
  addressConfig: {
    default: addressJson, validate: validateAddressConfig, getPlatform: getAddressPlatform,
    getApis: getConfiguredApis, getEnvironments: getConfiguredEnvironments, resolveEnvironment: resolveEnvironmentAddress
  },
  parameterConfig: {
    systemLocation: 'query', default: defaults, resolve,
    validate(config) { if (config?.schemaVersion !== 1) throw new Error('京东物流云参数配置版本无效'); return true; },
    getAuthorizationFieldIds: () => ['appKey', 'token', 'secret'],
    linkedValues: ({ urlBase, body }) => ({ path: new URL(urlBase).pathname, body: String(body ?? '') })
  },
  authorization: {
    fields: authFields, readValues,
    toHistory: (values) => ({ ...values }), fromHistory: (values) => ({ ...values }),
    findMissing: (values, ids) => authFields.find(({ id }) => ids.includes(id) && !String(values[id] ?? '').trim()),
    toSystemValues: (values) => ({ ...values })
  },
  signature: { algorithm: 'MD5（md5-salt）· 小写十六进制；HMAC · Base64', header: 'Query 参数 sign' }
});
