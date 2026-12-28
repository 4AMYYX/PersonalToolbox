import {
  DEFAULT_ADDRESS_CONFIG,
  getAddressPlatform,
  getConfiguredApis,
  getConfiguredEnvironments,
  resolveEnvironmentAddress,
  validateAddressConfig,
  JD_SP_API_ID
} from './address-config.js';
import {
  DEFAULT_JOS_PARAMETER_CONFIG,
  getAuthorizationFieldIds,
  resolveJosApiParameterConfig,
  validateJosParameterConfig
} from './parameter-config.js';
import { validateJdRequestPayload } from './request-validation.js';
import { effectiveBody } from './signing.js';
import { JD_MALL_LOGO } from '../../common/renderer/brand-assets.js';

const authorizationFields = Object.freeze([
  { id: 'appKey', key: 'X-JOS-App-Key', label: 'App-Key' },
  { id: 'token', key: 'X-JOS-Access-Token', label: 'Access-Token' },
  { id: 'secret', key: 'X-JOS-App-Secret', label: 'App-Secret' }
]);

function readAuthorizationValues(rows = []) {
  const values = new Map(rows.map((row) => [row.fieldId || row.kind, String(row.value ?? '')]));
  return Object.fromEntries(authorizationFields.map(({ id }) => [id, values.get(id) || '']));
}

function toAuthorizationHistory(values = {}) {
  return { appKey: String(values.appKey ?? ''), token: String(values.token ?? ''), secret: String(values.secret ?? '') };
}

function fromAuthorizationHistory(record = {}) {
  return { appKey: String(record.appKey ?? ''), token: String(record.token ?? ''), secret: String(record.secret ?? '') };
}

function findMissingAuthorization(values = {}, fieldIds = []) {
  return authorizationFields.find((field) => fieldIds.includes(field.id) && !String(values[field.id] ?? '').trim()) || null;
}

export const jdSpApiPlatform = Object.freeze({
  id: JD_SP_API_ID,
  name: '京东 SP-API 平台',
  brandMark: 'JD',
  logoUrl: JD_MALL_LOGO.url,
  logoSource: JD_MALL_LOGO.source,
  validateRequestPayload: validateJdRequestPayload,
  effectiveBody,
  addressConfig: Object.freeze({
    default: DEFAULT_ADDRESS_CONFIG,
    validate: validateAddressConfig,
    getPlatform: getAddressPlatform,
    getApis: getConfiguredApis,
    getEnvironments: getConfiguredEnvironments,
    resolveEnvironment: resolveEnvironmentAddress
  }),
  parameterConfig: Object.freeze({
    default: DEFAULT_JOS_PARAMETER_CONFIG,
    getAuthorizationFieldIds,
    resolve: resolveJosApiParameterConfig,
    validate: validateJosParameterConfig
  }),
  authorization: Object.freeze({
    fields: authorizationFields,
    readValues: readAuthorizationValues,
    toHistory: toAuthorizationHistory,
    fromHistory: fromAuthorizationHistory,
    findMissing: findMissingAuthorization,
    toSystemValues: (values = {}) => ({ ...values })
  }),
  signature: Object.freeze({
    algorithm: 'MD5 · 大写十六进制',
    header: 'X-JOS-Sign'
  })
});
