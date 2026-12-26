import crypto from 'node:crypto';
import { extractPathParameters } from '../../../shared/path-parameters.js';

const NO_BODY_METHODS = new Set(['GET', 'HEAD', 'TRACE']);
const REQUIRED_CREDENTIALS = [
  ['token', 'X-JOS-Access-Token'],
  ['appKey', 'X-JOS-App-Key'],
  ['secret', 'X-JOS-App-Secret'],
  ['timestamp', 'X-JOS-Timestamp']
];
const RESERVED_CUSTOM_HEADERS = new Set([
  'x-jos-access-token', 'x-jos-app-key', 'x-jos-timestamp', 'x-jos-sign',
  'x-jos-sign-method', 'x-jos-request-identity', 'x-jos-app-secret',
  'x-jos-content-type', 'content-type'
]);

function getSystemRow(rows, kind) {
  return rows.find((row) => row?.kind === kind);
}

function systemValue(rows, kind) {
  return String(getSystemRow(rows, kind)?.value ?? '').trim();
}

function rawSystemValue(rows, kind) {
  return String(getSystemRow(rows, kind)?.value ?? '');
}

function isStandardBeijingTimestamp(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth[month - 1]
    && hour <= 23 && minute <= 59 && second <= 59;
}

function validateTimestamp(row, value) {
  const controlType = row?.controlType || 'timestamp13';
  const valid = controlType === 'timestamp13'
    ? /^\d{13}$/.test(value)
    : controlType === 'timestamp10'
      ? /^\d{10}$/.test(value)
      : controlType === 'standardTimestamp'
        ? isStandardBeijingTimestamp(value)
        : false;
  if (!valid) throw new Error(`X-JOS-Timestamp 格式无效（${controlType}）`);
}

function validateRows(headerRows, queryRows) {
  if (!Array.isArray(headerRows)) throw new Error('请求头参数必须是列表');
  if (!Array.isArray(queryRows)) throw new Error('请求参数必须是列表');

  const headerKeys = new Set();
  for (const row of headerRows) {
    const key = String(row?.key ?? '').trim();
    if (!key) {
      if (row?.kind === 'custom' && row.enabled !== false) throw new Error('启用的自定义请求头缺少名称');
      continue;
    }
    const normalized = key.toLowerCase();
    if (headerKeys.has(normalized)) throw new Error(`请求头存在重复名称：${key}`);
    headerKeys.add(normalized);
  }

  const queryKeys = new Set();
  for (const row of queryRows) {
    const key = typeof row?.key === 'string' ? row.key : '';
    if (queryKeys.has(key)) throw new Error(`请求参数中存在重复的 Key：${key || '(空 Key)'}`);
    queryKeys.add(key);
    if (row?.enabled !== false && !key.trim()) throw new Error('启用的请求参数缺少名称');
  }
}

function activeQueryEntries(rows) {
  return rows
    .filter((row) => row && row.enabled === true && typeof row.key === 'string'
      && row.key.trim() !== '' && typeof row.value === 'string')
    .map(({ key, value }) => ({ key, value }));
}

function effectiveBody(body) {
  const text = String(body == null ? '' : body);
  if (!text) return '';
  try {
    JSON.parse(text);
  } catch {
    return text;
  }
  return text.replace(/[\r\n]/g, '');
}

function compareParameterNames(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function buildSortedEntries({ token, appKey, timestamp, body, queryParams, pathParams = [] }) {
  const entries = [
    { key: 'X-JOS-Access-Token', value: token, source: 'header' },
    { key: 'X-JOS-App-Key', value: appKey, source: 'header' },
    { key: 'X-JOS-Timestamp', value: timestamp, source: 'header' }
  ];
  if (body) entries.push({ key: 'body', value: body, source: 'body' });
  for (const { key, value } of queryParams) entries.push({ key, value, source: 'query' });
  for (const { key, value } of pathParams) entries.push({ key, value, source: 'path' });

  const names = new Set();
  for (const { key } of entries) {
    if (names.has(key)) throw new Error(`签名参数存在重复名称：${key}`);
    names.add(key);
  }

  // Sort a signing-only copy. The display and transport parameter order stays intact.
  return entries
    .map((entry, index) => ({ ...entry, index }))
    .sort((left, right) => compareParameterNames(left.key, right.key) || left.index - right.index)
    .map(({ index, ...entry }) => entry);
}

function addHeader(headers, key, value) {
  const existing = Object.keys(headers).find((candidate) => candidate.toLowerCase() === key.toLowerCase());
  if (existing) headers[existing] = String(value);
  else headers[key] = String(value);
}

function buildOutgoingHeaders({ headerRows, token, appKey, timestamp, identity, secret, sign, contentType }) {
  const generated = {
    'X-JOS-Access-Token': token,
    'X-JOS-App-Key': appKey,
    'X-JOS-Timestamp': timestamp,
    'X-JOS-Sign': sign,
    'X-JOS-Sign-Method': 'md5',
    'X-JOS-Content-Type': 'application/json; charset=utf-8'
  };
  if (identity) generated['X-JOS-Request-Identity'] = identity;
  generated.Accept = 'application/json';
  if (contentType) generated['Content-Type'] = contentType;

  const headers = {};
  for (const row of headerRows) {
    if (!row || row.enabled === false) continue;
    const key = String(row.key ?? '').trim();
    if (!key) continue;
    if (row.kind === 'secret') {
      if (row.enabled === true && secret) addHeader(headers, 'X-JOS-App-Secret', secret);
      continue;
    }
    if (row.kind === 'custom') {
      if (RESERVED_CUSTOM_HEADERS.has(key.toLowerCase())) continue;
      addHeader(headers, key, String(row.value ?? ''));
      continue;
    }
    if (Object.hasOwn(generated, key)) addHeader(headers, key, generated[key]);
  }

  for (const [key, value] of Object.entries(generated)) {
    if (!Object.keys(headers).some((candidate) => candidate.toLowerCase() === key.toLowerCase())) {
      addHeader(headers, key, value);
    }
  }
  return headers;
}

function buildUrl(urlBase, queryParams) {
  if (typeof urlBase !== 'string' || !urlBase.trim() || urlBase.length > 4096) {
    throw new Error('缺少合法的请求地址');
  }
  let url;
  try {
    url = new URL(urlBase);
  } catch {
    throw new Error('请求地址无效，请输入有效的绝对 HTTP/HTTPS 地址。');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('请求地址只支持 HTTP 或 HTTPS 协议。');
  if (url.username || url.password) throw new Error('请求地址不允许内嵌账号密码');
  url.search = '';
  url.hash = '';
  const params = new URLSearchParams();
  for (const { key, value } of queryParams) params.append(key, value);
  url.search = params.toString();
  return url.toString();
}

function toCurl({ method, url, headers, body }) {
  const quote = (value) => String(value).replace(/'/g, `'\\''`);
  const lines = [`curl --location --request ${method} '${quote(url)}' \\`];
  for (const [key, value] of Object.entries(headers)) {
    lines.push(`  --header '${quote(key + ': ' + value)}' \\`);
  }
  if (body) lines.push(`  --data '${quote(body)}'`);
  return lines.join('\n').replace(/ \\\n\s*$/, '');
}

/** Prepare a JD request for transport and return its immutable signing snapshot. */
export function prepareJdRequest(payload = {}) {
  const method = String(payload.method || 'POST').toUpperCase();
  const headerRows = payload.headerRows;
  const queryRows = payload.queryRows;
  validateRows(headerRows, queryRows);

  const credentials = Object.fromEntries(REQUIRED_CREDENTIALS.map(([kind]) => [
    kind,
    kind === 'timestamp' ? rawSystemValue(headerRows, kind) : systemValue(headerRows, kind)
  ]));
  for (const [kind, label] of REQUIRED_CREDENTIALS) {
    if (!credentials[kind]) throw new Error(`请先填写 ${label}`);
  }
  validateTimestamp(getSystemRow(headerRows, 'timestamp'), credentials.timestamp);

  const queryParams = activeQueryEntries(queryRows);
  const pathParams = extractPathParameters(payload.urlTemplate || '', payload.urlBase);
  const body = NO_BODY_METHODS.has(method) ? '' : effectiveBody(payload.body);
  const identity = systemValue(headerRows, 'identity');
  const sortedEntries = buildSortedEntries({
    token: credentials.token,
    appKey: credentials.appKey,
    timestamp: credentials.timestamp,
    body,
    queryParams,
    pathParams
  });
  const secret = credentials.secret;
  const signString = secret + sortedEntries.map(({ key, value }) => key + value).join('') + secret;
  const sign = crypto.createHash('md5').update(signString, 'utf8').digest('hex').toUpperCase();
  const contentType = String(payload.contentType ?? '');
  const headers = buildOutgoingHeaders({
    headerRows,
    token: credentials.token,
    appKey: credentials.appKey,
    timestamp: credentials.timestamp,
    identity,
    secret,
    sign,
    contentType
  });
  for (const [key, value] of Object.entries(headers)) {
    if (/[\r\n]/.test(key) || /[\r\n]/.test(value)) {
      throw new Error(`请求头包含换行符：${key}`);
    }
  }
  const url = buildUrl(payload.urlBase, queryParams);
  const sentAt = Number(payload.sentAt) || Date.now();
  const snapshot = {
    url,
    method,
    headers,
    queryParams: queryParams.map(({ key, value }) => ({ key, value })),
    body,
    sign,
    signString,
    sortedEntries,
    secret,
    sentAt
  };
  if (payload.urlTemplate) {
    snapshot.urlTemplate = String(payload.urlTemplate);
    snapshot.pathParams = pathParams;
  }
  snapshot.curl = toCurl(snapshot);
  return snapshot;
}
