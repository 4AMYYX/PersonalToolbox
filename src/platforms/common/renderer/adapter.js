import { validateAddressConfig, getAddressPlatform, getConfiguredApis, getConfiguredEnvironments, resolveEnvironmentAddress } from '../../jd-sp-api/renderer/address-config.js';

export function createPlatformAdapter(config, { bodyPreview = (body) => String(body ?? '') } = {}) {
  const auth = config.auth.map((field) => ({ id: field.fieldId, key: field.key, label: field.key }));
  const authIds = auth.map(({ id }) => id);
  const parameterDefaults = { schemaVersion: 1 };
  const apis = config.addressConfig.platforms[config.id].apis;
  function resolve(_settings, apiId) {
    const api = apis[apiId];
    const definitions = [...config.parameters, ...(api?.parameters || [])];
    return {
      headerConfig: [],
      queryConfig: definitions.map((field) => ({
        defaultValue: '', editable: true, required: false, deletable: false, visible: true,
        ignoreAllowed: false, ignoreByDefault: false, controlType: 'input', options: [], ...field,
        ...(field.fieldId === 'protocolMethod' ? { defaultValue: api?.apiName || '' } : {})
      })),
      authorizationFieldIds: authIds, contentType: config.contentType,
      customRowDefaults: { header: { editable: true, deletable: true, visible: true, ignoreByDefault: false }, query: { editable: true, deletable: true, visible: true, ignoreByDefault: false } }
    };
  }
  return {
    id: config.id, name: config.name, brandMark: config.brandMark,
    logoUrl: config.logo ? `app://bundle/platforms/${config.id}/${config.logo}` : '',
    parametersInUrl: config.urlParameters,
    logicalBodyForBodyless: config.id === 'douyin',
    bodyHint: config.bodyHint,
    normalizeSuffix: (value) => value ? '/' + String(value).replace(/^\/+/, '') : '',
    validateRequestPayload({ queryRows, body, apiId, method }) {
      for (const field of config.auth) if (!String(queryRows.find((row) => row.key === field.key)?.value ?? '').trim()) throw new Error(`请先填写 ${field.key}`);
      if (apis[apiId]?.requestBodyRequired && (config.id === 'douyin' || !['GET', 'HEAD', 'TRACE'].includes(method)) && !String(body).trim()) throw new Error('请先填写请求报文');
    },
    addressConfig: {
      default: config.addressConfig, validate: validateAddressConfig, getPlatform: getAddressPlatform,
      getApis: (settings, id) => getConfiguredApis(settings, id).map((api) => ({ ...api, docsUrl: api.docsUrl || config.signatureDocs || '' })),
      getEnvironments: getConfiguredEnvironments, resolveEnvironment: resolveEnvironmentAddress
    },
    parameterConfig: {
      systemLocation: 'query', default: parameterDefaults, resolve,
      getAuthorizationFieldIds: () => authIds,
      validate: (settings) => { if (settings?.schemaVersion !== 1) throw new Error('参数配置版本无效'); return true; },
      linkedValues({ urlBase, body }) {
        return {
          ...(config.methodFromPath ? { protocolMethod: new URL(urlBase).pathname.slice(1).replaceAll('/', '.') } : {}),
          ...(config.bodyLink ? { body: bodyPreview(body) } : {})
        };
      }
    },
    authorization: {
      fields: auth,
      readValues: (rows = []) => Object.fromEntries(auth.map(({ id, key }) => [id, String(rows.find((row) => row.fieldId === id || row.key === key)?.value ?? '')])),
      toHistory: (values) => ({ ...values }), fromHistory: (values) => ({ ...values }), toSystemValues: (values) => ({ ...values }),
      findMissing: (values, ids) => auth.find(({ id }) => ids.includes(id) && !String(values[id] ?? '').trim())
    },
    signature: { algorithm: config.signatureAlgorithm, header: config.signatureField || 'sign' }
  };
}
