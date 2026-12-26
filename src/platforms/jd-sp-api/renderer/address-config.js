import DEFAULT_ADDRESS_CONFIG_JSON from '../address-config.json' with { type: 'json' };
import { HTTP_METHODS } from '../../../shared/http-methods.js';

export const JD_SP_API_ID = 'jd-sp-api';
export const ADDRESS_CONFIG_SCHEMA_VERSION = 1;
export const METHODS = HTTP_METHODS;
export const DEFAULT_ADDRESS_CONFIG = structuredClone(DEFAULT_ADDRESS_CONFIG_JSON);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validateBaseUrl(value, where) {
  assert(typeof value === 'string' && value.trim(), `${where} 必须是非空 HTTPS 地址`);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${where} 不是有效 URL`);
  }
  assert(url.protocol === 'https:', `${where} 只允许 HTTPS`);
  assert(!url.username && !url.password, `${where} 不允许包含账号密码`);
  assert(!url.search && !url.hash, `${where} 不能包含 Query 或片段`);
  assert(value === value.trim(), `${where} 不能包含首尾空格`);
}

function validateDocumentationUrl(value, where) {
  assert(typeof value === 'string', `${where} 必须是字符串`);
  if (!value) return;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${where} 不是有效 URL`);
  }
  assert(url.protocol === 'https:', `${where} 只允许 HTTPS`);
  assert(!url.username && !url.password, `${where} 不允许包含账号密码`);
}

function validateApi(api, apiName, where) {
  assert(/^[A-Za-z][A-Za-z0-9_]*$/.test(apiName), `${where} 接口键必须是英文接口名`);
  assert(isRecord(api), `${where} 必须是对象`);
  assert(typeof api.name === 'string' && api.name.trim(), `${where}.name 必须是非空中文名称`);
  assert(typeof api.method === 'string' && METHODS.includes(api.method), `${where}.method 不是受支持的 HTTP 方法`);
  assert(typeof api.suffix === 'string', `${where}.suffix 必须是字符串`);
  assert(!/[?#]/.test(api.suffix), `${where}.suffix 不能包含 Query 或 URL 片段`);
  assert(typeof api.docsUrl === 'string', `${where}.docsUrl 必须是字符串`);
  validateDocumentationUrl(api.docsUrl, `${where}.docsUrl`);
  assert(typeof api.sample === 'string', `${where}.sample 必须是字符串`);
  for (const field of ['hint', 'description']) {
    if (api[field] !== undefined) assert(typeof api[field] === 'string', `${where}.${field} 必须是字符串`);
  }
  for (const field of ['requestBody', 'requestBodyRequired', 'supportsCustomMethod', 'supportsCustomSuffix', 'resetBodyOnSelect']) {
    if (api[field] !== undefined) assert(typeof api[field] === 'boolean', `${where}.${field} 必须是布尔值`);
  }
  if (api.requestBodyMode !== undefined) {
    assert(['none', 'json', 'xml', 'text'].includes(api.requestBodyMode), `${where}.requestBodyMode 无效`);
  }
  if (api.paramsLocation !== undefined) {
    assert(['query', 'body'].includes(api.paramsLocation), `${where}.paramsLocation 无效`);
  }
}

export function validateAddressConfig(config) {
  assert(isRecord(config), '地址配置必须是 JSON 对象');
  assert(config.schemaVersion === ADDRESS_CONFIG_SCHEMA_VERSION, `schemaVersion 必须为 ${ADDRESS_CONFIG_SCHEMA_VERSION}`);
  assert(isRecord(config.platforms), 'platforms 必须是对象');
  assert(Object.keys(config.platforms).length > 0, 'platforms 不能为空');

  for (const [platformId, platform] of Object.entries(config.platforms)) {
    const where = `platforms.${platformId}`;
    assert(/^[a-z][a-z0-9-]*$/.test(platformId), `${where} 平台 ID 格式无效`);
    assert(isRecord(platform), `${where} 必须是对象`);
    assert(typeof platform.name === 'string' && platform.name.trim(), `${where}.name 必须是非空字符串`);
    assert(isRecord(platform.baseUrls) && Object.keys(platform.baseUrls).length > 0, `${where}.baseUrls 必须至少配置一个环境地址`);
    const environmentUrls = new Set();
    for (const [environmentId, environment] of Object.entries(platform.baseUrls)) {
      const envWhere = `${where}.baseUrls.${environmentId}`;
      assert(/^[a-z][a-z0-9-]*$/.test(environmentId), `${envWhere} 环境 ID 格式无效`);
      assert(isRecord(environment), `${envWhere} 必须是对象`);
      assert(typeof environment.label === 'string' && environment.label.trim(), `${envWhere}.label 必须是非空字符串`);
      validateBaseUrl(environment.url, `${envWhere}.url`);
      const parsedUrl = new URL(environment.url);
      const normalizedUrl = `${parsedUrl.origin}${parsedUrl.pathname.replace(/\/+$/, '')}`;
      assert(!environmentUrls.has(normalizedUrl), `${where}.baseUrls 存在重复环境地址：${environment.url}`);
      environmentUrls.add(normalizedUrl);
      assert(typeof environment.production === 'boolean', `${envWhere}.production 必须是布尔值`);
    }
    assert(isRecord(platform.apis) && Object.keys(platform.apis).length > 0, `${where}.apis 必须至少包含一个接口`);
    for (const [apiName, api] of Object.entries(platform.apis)) validateApi(api, apiName, `${where}.apis.${apiName}`);
  }
  return true;
}

export function getAddressPlatforms(config = DEFAULT_ADDRESS_CONFIG) {
  validateAddressConfig(config);
  return Object.entries(config.platforms).map(([id, platform]) => ({ id, ...platform }));
}

export function getAddressPlatform(config = DEFAULT_ADDRESS_CONFIG, platformId = JD_SP_API_ID) {
  validateAddressConfig(config);
  const platform = config.platforms[String(platformId || '')];
  if (!platform) throw new Error(`地址配置中不存在平台：${String(platformId || '')}`);
  return { id: String(platformId), ...platform };
}

export function getConfiguredApis(config = DEFAULT_ADDRESS_CONFIG, platformId = JD_SP_API_ID) {
  const platform = getAddressPlatform(config, platformId);
  return Object.entries(platform.apis).map(([id, api]) => ({
    id, apiName: id, ...api,
    resetBodyOnSelect: api.resetBodyOnSelect
      ?? DEFAULT_ADDRESS_CONFIG.platforms[platformId]?.apis?.[id]?.resetBodyOnSelect ?? false
  }));
}

export function getConfiguredEnvironments(config = DEFAULT_ADDRESS_CONFIG, platformId = JD_SP_API_ID) {
  const platform = getAddressPlatform(config, platformId);
  return Object.entries(platform.baseUrls).map(([id, environment]) => ({ id, ...environment }));
}

export function resolveAddressEnvironment(config, platformId, address) {
  return resolveEnvironmentAddress(getConfiguredEnvironments(config, platformId), address);
}

export function resolveEnvironmentAddress(environments, address) {
  const candidate = new URL(address);
  const candidates = environments
    .map((environment) => ({ ...environment, parsedBase: new URL(environment.url) }))
    .sort((left, right) => right.parsedBase.pathname.length - left.parsedBase.pathname.length);

  for (const environment of candidates) {
    const basePath = environment.parsedBase.pathname.replace(/\/+$/, '');
    const matchesPath = candidate.pathname === basePath || candidate.pathname.startsWith(`${basePath}/`);
    if (candidate.origin !== environment.parsedBase.origin || !matchesPath) continue;
    return {
      environmentId: environment.id,
      environment,
      suffix: candidate.pathname.slice(basePath.length).replace(/^\/+/, ''),
      query: candidate.search
    };
  }
  return null;
}

export function getDefaultApi(apiId) {
  return getConfiguredApis(DEFAULT_ADDRESS_CONFIG, JD_SP_API_ID).find((api) => api.id === apiId) || null;
}
