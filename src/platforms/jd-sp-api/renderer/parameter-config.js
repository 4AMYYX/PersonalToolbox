export const SYSTEM_HEADER_KEYS = Object.freeze({
  token: 'X-JOS-Access-Token',
  appKey: 'X-JOS-App-Key',
  josContentType: 'X-JOS-Content-Type',
  identity: 'X-JOS-Request-Identity',
  signMethod: 'X-JOS-Sign-Method',
  timestamp: 'X-JOS-Timestamp',
  sign: 'X-JOS-Sign',
  secret: 'X-JOS-App-Secret',
  accept: 'Accept'
});

const TIMESTAMP_TYPES = new Set(['standardTimestamp', 'timestamp13', 'timestamp10']);
const CONTROL_TYPES = new Set(['input', 'select', ...TIMESTAMP_TYPES]);
const CONTENT_TYPES = new Set([
  '',
  'application/json',
  'application/x-www-form-urlencoded',
  'text/plain'
]);
export const DEFAULT_AUTHORIZATION_FIELD_IDS = Object.freeze(['appKey', 'token', 'secret']);

export function getAuthorizationFieldIds(config) {
  const configured = config?.platforms?.['jd-sp-api']?.authorizationFieldIds;
  return Array.isArray(configured) ? configured.slice() : [...DEFAULT_AUTHORIZATION_FIELD_IDS];
}

function headerRow(fieldId, options = {}) {
  const key = SYSTEM_HEADER_KEYS[fieldId];
  const controlType = options.controlType || 'input';
  const timestamp = TIMESTAMP_TYPES.has(controlType);
  return {
    fieldId,
    key,
    controlType,
    options: options.options || [],
    defaultValue: options.defaultValue ?? '',
    editable: options.editable ?? true,
    required: options.required ?? false,
    deletable: false,
    ignoreByDefault: options.ignoreByDefault ?? false,
    timestampMode: options.timestampMode ?? (timestamp ? controlType : null),
    autoByDefault: options.autoByDefault ?? timestamp,
    isSignatureField: options.isSignatureField ?? fieldId === 'sign',
    signable: options.signable ?? ['token', 'appKey', 'timestamp', 'secret'].includes(fieldId),
    visible: options.visible ?? fieldId !== 'accept',
    order: options.order
  };
}

const DEFAULT_SYSTEM_HEADERS = [
  headerRow('token', { required: true, order: 10 }),
  headerRow('appKey', { required: true, order: 20 }),
  headerRow('josContentType', {
    editable: false,
    required: true,
    defaultValue: 'application/json; charset=utf-8',
    order: 30
  }),
  headerRow('identity', {
    controlType: 'select',
    required: true,
    defaultValue: 'vender',
    options: [
      { value: 'vender', label: 'vender' },
      { value: 'supplier', label: 'supplier' },
      { value: 'userPin', label: 'userPin' }
    ],
    order: 40
  }),
  headerRow('signMethod', { editable: false, required: true, defaultValue: 'md5', order: 50 }),
  headerRow('timestamp', {
    controlType: 'timestamp13',
    required: true,
    autoByDefault: true,
    order: 60
  }),
  headerRow('sign', {
    editable: false,
    required: true,
    defaultValue: '',
    isSignatureField: true,
    signable: false,
    order: 70
  }),
  headerRow('secret', { required: true, ignoreByDefault: true, order: 80 }),
  headerRow('accept', {
    editable: false,
    required: true,
    defaultValue: 'application/json',
    visible: false,
    signable: false,
    isSignatureField: false,
    order: 90
  })
];

function customRowDefaults() {
  return {
    header: {
      key: '',
      controlType: 'input',
      options: [],
      defaultValue: '',
      editable: true,
      required: false,
      deletable: true,
      ignoreByDefault: false,
      timestampMode: null,
      autoByDefault: false,
      isSignatureField: false,
      signable: false,
      visible: true,
      order: 0
    },
    query: {
      key: '',
      controlType: 'input',
      options: [],
      defaultValue: '',
      editable: true,
      required: false,
      deletable: true,
      ignoreByDefault: false,
      timestampMode: null,
      autoByDefault: false,
      isSignatureField: false,
      signable: true,
      visible: true,
      order: 0
    }
  };
}

const API_IDS = [
  'postWaybill',
  'batchPostWaybillPrintData',
  'patchWaybill',
  'listContractCarrierOutlets',
  'listCarriers',
  'listPrintTemplates'
];

function queryRow(key, defaultValue, order) {
  return {
    key,
    controlType: 'input',
    options: [],
    defaultValue,
    editable: true,
    required: false,
    deletable: true,
    ignoreByDefault: false,
    timestampMode: null,
    autoByDefault: false,
    isSignatureField: false,
    signable: true,
    visible: true,
    order
  };
}

const DEFAULT_APIS = Object.fromEntries(API_IDS.map((apiId) => {
  let queryConfig = [];
  if (apiId === 'listContractCarrierOutlets' || apiId === 'listCarriers') {
    queryConfig = [queryRow('scopeSet', 'all', 10)];
  } else if (apiId === 'listPrintTemplates') {
    queryConfig = [queryRow('providerCode', '', 10), queryRow('templateType', '', 20)];
  }
  return [apiId, { headerConfig: null, queryConfig, contentType: 'application/json' }];
}));

export const DEFAULT_JOS_PARAMETER_CONFIG = {
  schemaVersion: 1,
  platforms: {
    'jd-sp-api': {
      contentType: 'application/json',
      authorizationFieldIds: [...DEFAULT_AUTHORIZATION_FIELD_IDS],
      defaultHeaders: DEFAULT_SYSTEM_HEADERS,
      customRowDefaults: customRowDefaults(),
      apis: DEFAULT_APIS
    }
  }
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validateOptions(row, where) {
  assert(Array.isArray(row.options), `${where}.options 必须是数组`);
  const values = new Set();
  for (const [index, option] of row.options.entries()) {
    assert(isPlainObject(option), `${where}.options[${index}] 必须是对象`);
    assert(typeof option.value === 'string' && option.value.length > 0, `${where}.options[${index}].value 必须是非空字符串`);
    assert(typeof option.label === 'string', `${where}.options[${index}].label 必须是字符串`);
    assert(!values.has(option.value), `${where}.options 存在重复 value：${option.value}`);
    values.add(option.value);
  }
  if (row.controlType === 'select') assert(row.options.length > 0, `${where}.controlType 为 select 时 options 不能为空`);
}

function validateRow(row, where, { systemHeader = false } = {}) {
  assert(isPlainObject(row), `${where} 必须是对象`);
  assert(typeof row.key === 'string', `${where}.key 必须是字符串`);
  assert(CONTROL_TYPES.has(row.controlType), `${where}.controlType 无效`);
  assert(['string', 'number', 'boolean'].includes(typeof row.defaultValue), `${where}.defaultValue 必须是字符串、数字或布尔值`);
  for (const field of ['editable', 'required', 'deletable', 'ignoreByDefault', 'isSignatureField']) {
    assert(typeof row[field] === 'boolean', `${where}.${field} 必须是布尔值`);
  }
  assert(Number.isFinite(row.order), `${where}.order 必须是有限数字`);
  validateOptions(row, where);

  if (row.timestampMode !== undefined && row.timestampMode !== null) {
    assert(TIMESTAMP_TYPES.has(row.timestampMode), `${where}.timestampMode 无效`);
    assert(TIMESTAMP_TYPES.has(row.controlType), `${where}.timestampMode 仅适用于时间戳控件`);
  }
  if (row.autoByDefault !== undefined) {
    assert(typeof row.autoByDefault === 'boolean', `${where}.autoByDefault 必须是布尔值`);
    if (row.autoByDefault) assert(TIMESTAMP_TYPES.has(row.controlType), `${where}.autoByDefault 仅适用于时间戳控件`);
  }
  if (row.visible !== undefined) assert(typeof row.visible === 'boolean', `${where}.visible 必须是布尔值`);
  if (row.signable !== undefined) assert(typeof row.signable === 'boolean', `${where}.signable 必须是布尔值`);

  if (systemHeader) {
    assert(Object.hasOwn(SYSTEM_HEADER_KEYS, row.fieldId), `${where}.fieldId 不是受支持的系统请求头标识`);
    assert(row.key === SYSTEM_HEADER_KEYS[row.fieldId], `${where}.key 与不可变系统请求头 ${row.fieldId} 不匹配`);
    assert(row.deletable === false, `${where} 系统请求头不可删除`);
    if (row.fieldId === 'secret') assert(row.ignoreByDefault, 'App-Secret 必须默认忽略发送');
    if (row.fieldId === 'accept') {
      assert(row.visible === false, 'Accept 必须设置 visible:false');
      assert(row.signable === false, 'Accept 必须设置 signable:false');
      assert(row.isSignatureField === false, 'Accept 必须设置 isSignatureField:false');
    }
  } else if (row.fieldId !== undefined) {
    assert(typeof row.fieldId === 'string' && row.fieldId.length > 0, `${where}.fieldId 必须是非空字符串`);
  }
}

function validateRows(rows, where, options = {}) {
  assert(Array.isArray(rows), `${where} 必须是数组`);
  const keys = new Set();
  const fieldIds = new Set();
  for (const [index, row] of rows.entries()) {
    const rowWhere = `${where}[${index}]`;
    validateRow(row, rowWhere, options);
    if (options.systemHeader) {
      assert(!fieldIds.has(row.fieldId), `${where} 存在重复 fieldId：${row.fieldId}`);
      fieldIds.add(row.fieldId);
    }
    if (row.key) {
      const normalizedKey = options.systemHeader ? row.key.toLowerCase() : row.key;
      assert(!keys.has(normalizedKey), `${where} 存在重复 key：${row.key}`);
      keys.add(normalizedKey);
    }
  }
  return fieldIds;
}

function validateContentType(value, where) {
  assert(typeof value === 'string' && CONTENT_TYPES.has(value), `${where} 必须为空、application/json、application/x-www-form-urlencoded 或 text/plain（multipart 暂不可用）`);
}

function validateHeaderConfig(rows, where) {
  assert(Array.isArray(rows), `${where} 必须是数组`);
  const systemRows = rows.filter((row) => row?.fieldId !== undefined);
  const customRows = rows.filter((row) => row?.fieldId === undefined);
  const ids = validateRows(systemRows, `${where} 系统参数`, { systemHeader: true });
  validateRows(customRows, `${where} 自定义参数`);
  for (const fieldId of Object.keys(SYSTEM_HEADER_KEYS)) {
    assert(ids.has(fieldId), `${where} 缺少系统请求头 ${fieldId}`);
  }
  const allKeys = new Set();
  for (const [index, row] of rows.entries()) {
    const normalized = String(row.key ?? '').trim().toLowerCase();
    if (!normalized) continue;
    assert(!allKeys.has(normalized), `${where}[${index}] 与同组请求头重名：${row.key}`);
    allKeys.add(normalized);
  }
  const systemKeySet = new Set(systemRows.map((row) => row.key.toLowerCase()));
  for (const [index, row] of customRows.entries()) {
    assert(!systemKeySet.has(row.key.toLowerCase()), `${where} 自定义请求头不能覆盖系统请求头：${row.key}`);
  }
  assert(systemRows.every((row) => row.visible !== false || row.fieldId === 'accept'), `${where} 仅 Accept 可以隐藏`);
  return true;
}

function validateAuthorizationFieldsEditable(rows, fieldIds, where) {
  for (const fieldId of fieldIds) {
    const row = rows.find((item) => item.fieldId === fieldId);
    assert(row?.editable === true, `${where} 授权字段 ${fieldId} 必须存在且可编辑`);
  }
}

function validateApiEntry(entry, where, authorizationFieldIds) {
  if (Array.isArray(entry)) {
    validateRows(entry, where);
    return;
  }
  assert(isPlainObject(entry), `${where} 必须是数组或对象`);
  if (entry.headerConfig !== undefined && entry.headerConfig !== null) {
    validateHeaderConfig(entry.headerConfig, `${where}.headerConfig`);
    validateAuthorizationFieldsEditable(entry.headerConfig, authorizationFieldIds, `${where}.headerConfig`);
  }
  if (entry.queryConfig !== undefined) validateRows(entry.queryConfig, `${where}.queryConfig`);
  if (entry.contentType !== undefined) validateContentType(entry.contentType, `${where}.contentType`);
}

export function validateJosParameterConfig(config) {
  assert(isPlainObject(config), '参数配置必须是 JSON 对象');
  assert(config.schemaVersion === 1, 'schemaVersion 必须为 1');
  assert(isPlainObject(config.platforms), 'platforms 必须是对象');
  const platform = config.platforms['jd-sp-api'];
  assert(isPlainObject(platform), 'platforms 必须包含 jd-sp-api 对象');
  assert(
    platform.authorizationFieldIds === undefined || Array.isArray(platform.authorizationFieldIds),
    'jd-sp-api.authorizationFieldIds 必须是数组'
  );
  const authorizationFieldIds = getAuthorizationFieldIds(config);
  const allowedAuthorizationFields = new Set(DEFAULT_AUTHORIZATION_FIELD_IDS);
  assert(
    authorizationFieldIds.length === DEFAULT_AUTHORIZATION_FIELD_IDS.length
      && new Set(authorizationFieldIds).size === authorizationFieldIds.length
      && authorizationFieldIds.every((fieldId) => allowedAuthorizationFields.has(fieldId)),
    'jd-sp-api.authorizationFieldIds 必须且只能包含 appKey、token、secret'
  );
  validateContentType(platform.contentType, 'jd-sp-api.contentType');
  validateHeaderConfig(platform.defaultHeaders, 'jd-sp-api.defaultHeaders');
  validateAuthorizationFieldsEditable(platform.defaultHeaders, authorizationFieldIds, 'jd-sp-api.defaultHeaders');

  assert(isPlainObject(platform.customRowDefaults), 'jd-sp-api.customRowDefaults 必须是对象');
  for (const section of ['header', 'query']) {
    validateRow(platform.customRowDefaults[section], `jd-sp-api.customRowDefaults.${section}`);
  }

  assert(isPlainObject(platform.apis), 'jd-sp-api.apis 必须是对象');
  for (const [apiId, entry] of Object.entries(platform.apis)) {
    assert(apiId.length > 0, 'jd-sp-api.apis 的接口标识不能为空');
    validateApiEntry(entry, `jd-sp-api.apis.${apiId}`, authorizationFieldIds);
  }
  return true;
}

function clone(value) {
  return structuredClone(value);
}

function byOrder(a, b) {
  return Number(a.order) - Number(b.order);
}

export function resolveJosApiParameterConfig(config, apiId) {
  validateJosParameterConfig(config);
  const platform = config.platforms['jd-sp-api'];
  const apiEntry = platform.apis[String(apiId ?? '')];
  const headerConfig = !Array.isArray(apiEntry) && apiEntry?.headerConfig != null
    ? apiEntry.headerConfig
    : platform.defaultHeaders;
  const queryConfig = Array.isArray(apiEntry) ? apiEntry : apiEntry?.queryConfig || [];
  const orderedHeaders = clone(headerConfig).sort((a, b) => {
    const aCustom = a.fieldId === undefined ? 1 : 0;
    const bCustom = b.fieldId === undefined ? 1 : 0;
    return aCustom - bCustom || byOrder(a, b);
  });
  return {
    headerConfig: orderedHeaders,
    authorizationFieldIds: getAuthorizationFieldIds(config),
    queryConfig: clone(queryConfig).sort(byOrder),
    customRowDefaults: clone(platform.customRowDefaults),
    contentType: !Array.isArray(apiEntry) && apiEntry && Object.hasOwn(apiEntry, 'contentType')
      ? apiEntry.contentType
      : platform.contentType
  };
}
