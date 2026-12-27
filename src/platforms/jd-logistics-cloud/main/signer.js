import crypto from 'node:crypto';
import { validateRequest, NO_BODY_METHODS } from '../protocol.js';
import { extractPathParameters } from '../../../shared/path-parameters.js';

/** JDL's fixed protocol signature is intentionally independent of JD SP-API. */
export function prepareLogisticsRequest(payload = {}) {
  if (!Array.isArray(payload.headerRows) || !Array.isArray(payload.queryRows)) throw new Error('参数必须是列表');
  validateRequest(payload);
  const url = new URL(payload.urlBase);
  const rows = payload.queryRows;
  const get = (key) => String(rows.find((row) => row.key === key)?.value ?? '');
  const secret = get('secret');
  const method = String(payload.method || 'POST').toUpperCase();
  const body = NO_BODY_METHODS.has(method) ? '' : String(payload.body);
  const algorithm = get('algorithm') || 'md5-salt';
  const sortedEntries = [
    { key: 'access_token', value: get('access_token'), source: 'query' },
    { key: 'app_key', value: get('app_key'), source: 'query' },
    { key: 'method', value: url.pathname, source: 'path' },
    { key: 'param_json', value: body, source: 'body' },
    { key: 'timestamp', value: get('timestamp'), source: 'query' },
    { key: 'v', value: get('v'), source: 'query' }
  ];
  const signString = secret + sortedEntries.map(({ key, value }) => key + value).join('') + secret;
  const sign = algorithm === 'md5-salt'
    ? crypto.createHash('md5').update(signString, 'utf8').digest('hex')
    : crypto.createHmac(algorithm.slice(4).toLowerCase(), secret).update(signString, 'utf8').digest('base64');
  // Virtual signing fields and the local secret never enter URL/body/headers.
  const virtual = new Set(['method', 'param_json', 'secret', 'app_secret', 'sign']);
  const queryParams = rows.filter((row) => row.enabled !== false && row.key && !virtual.has(row.key))
    .map((row) => ({ key: row.key, value: String(row.value ?? '') }));
  queryParams.push({ key: 'sign', value: sign });
  url.search = new URLSearchParams(queryParams.map(({ key, value }) => [key, value])).toString();
  const headers = {};
  const seenHeaders = new Set();
  for (const row of payload.headerRows) {
    if (row.enabled === false) continue;
    const key = String(row.key);
    if (seenHeaders.has(key.toLowerCase())) throw new Error(`请求头存在重复名称：${key}`);
    seenHeaders.add(key.toLowerCase());
    headers[key] = String(row.value ?? '');
  }
  for (const key of Object.keys(headers)) if (key.toLowerCase() === 'content-type') delete headers[key];
  if (!NO_BODY_METHODS.has(method)) headers['Content-Type'] = String(payload.contentType);
  headers['lop-tz'] = '8';
  const pathParams = extractPathParameters(payload.urlTemplate || '', payload.urlBase);
  const snapshot = {
    platformId: 'jd-logistics-cloud', url: url.toString(), method, headers, queryParams, body,
    algorithm, sign, signString, sortedEntries, secret, pathParams, sentAt: Number(payload.sentAt) || Date.now(),
    ...(payload.urlTemplate ? { urlTemplate: payload.urlTemplate } : {})
  };
  const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
  snapshot.curl = [`curl --request ${method} ${quote(snapshot.url)}`, ...Object.entries(headers).map(([key, value]) => `  --header ${quote(key + ': ' + value)}`), ...(body ? [`  --data-raw ${quote(body)}`] : [])].join(' \\\n');
  return snapshot;
}
