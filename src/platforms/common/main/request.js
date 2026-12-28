import { validateHeaderName, validateHeaderValue } from 'node:http';
import { HTTP_METHODS } from '../../../shared/http-methods.js';
import { extractPathParameters } from '../../../shared/path-parameters.js';

// Shared transport/validation only. Each platform owns its signature algorithm.
export function requestContext(payload, config) {
  if (!Array.isArray(payload.headerRows) || !Array.isArray(payload.queryRows)) throw new Error('请求参数必须是列表');
  const url = new URL(payload.urlBase);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('请求基础地址无效');
  const method = String(payload.method || 'POST').toUpperCase();
  if (!HTTP_METHODS.includes(method)) throw new Error('不支持的请求方式');
  const seen = new Set();
  for (const row of payload.queryRows) {
    if (!row?.key && row?.enabled === false) continue;
    const key = String(row?.key ?? '');
    if (!key.trim() || seen.has(key)) throw new Error(`请求参数名称为空或重复：${key}`);
    seen.add(key);
  }
  const get = (key) => String(payload.queryRows.find((row) => row.key === key)?.value ?? '');
  for (const field of config.auth) if (!get(field.key).trim()) throw new Error(`请先填写 ${field.key}`);
  for (const field of config.parameters.filter((field) => field.fieldId === 'timestamp')) {
    const value = get(field.key);
    if (field.controlType === 'timestamp10' && !/^\d{10}$/.test(value)) throw new Error('时间戳应为10位秒级时间戳');
    if (field.controlType === 'standardTimestamp') {
      const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
      if (!match) throw new Error('时间戳应为北京时间 yyyy-MM-dd HH:mm:ss');
      const [, y, mo, d, h, mi, s] = match.map(Number);
      const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
      if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) throw new Error('时间戳日期无效');
    }
  }
  for (const row of payload.queryRows) {
    if (row.required && !get(row.key).trim()) throw new Error(`请先填写 ${row.key}`);
    if (row.fieldId === 'timestamp') {
      const type = row.controlType;
      if (type === 'timestamp10' && !/^\d{10}$/.test(row.value)) throw new Error('时间戳应为10位秒级时间戳');
      if (type === 'standardTimestamp' && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.value)) throw new Error('时间戳应为北京时间 yyyy-MM-dd HH:mm:ss');
    }
  }
  const headers = {};
  const names = new Set();
  const secretKeys = new Set(config.auth.filter((field) => field.fieldId === 'secret').map((field) => field.key.toLowerCase()));
  for (const row of payload.headerRows) {
    if (row.enabled === false) continue;
    const key = String(row.key ?? '');
    if (names.has(key.toLowerCase())) throw new Error(`请求头重复：${key}`);
    if (secretKeys.has(key.toLowerCase())) throw new Error('密钥请在平台参数区填写');
    validateHeaderName(key); validateHeaderValue(key, String(row.value ?? ''));
    names.add(key.toLowerCase()); headers[key] = String(row.value ?? '');
  }
  const active = payload.queryRows.filter((row) => row.enabled !== false && row.key).map(({ key, value }) => ({ key, value: String(value ?? '') }));
  return { payload, config, url, method, get, active, headers, logicalBody: String(payload.body ?? '') };
}

export function jsonObject(text, allowEmpty = false) {
  if (allowEmpty && !String(text).trim()) return {};
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('请求报文必须是有效的 JSON 对象'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('请求报文最外层应为 JSON 对象 {}');
  return data;
}

export function sorted(entries) { return entries.slice().sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0); }
export function entriesWithout(ctx, keys) { return ctx.active.filter(({ key }) => !keys.includes(key)); }

export function finishRequest(ctx, { query = [], form = [], body = ctx.logicalBody, contentType = 'application/json', sign = '', signString = '', sortedEntries = [], algorithm, computedValues = {} } = {}) {
  const url = new URL(ctx.url);
  url.search = new URLSearchParams(query.map(({ key, value }) => [key, value])).toString();
  const noBody = ['GET', 'HEAD', 'TRACE'].includes(ctx.method);
  let actualBody = form.length ? new URLSearchParams(form.map(({ key, value }) => [key, value])).toString() : body;
  // Form-only APIs put their parameters into Query for bodyless debugging methods.
  if (noBody && form.length) {
    for (const { key, value } of form) url.searchParams.append(key, value);
    query = [...query, ...form]; form = [];
  }
  if (noBody) actualBody = '';
  const headers = { ...ctx.headers };
  for (const key of Object.keys(headers)) if (key.toLowerCase() === 'content-type') delete headers[key];
  if (!noBody) headers['Content-Type'] = `${form.length ? 'application/x-www-form-urlencoded' : contentType}; charset=utf-8`;
  const snapshot = {
    platformId: ctx.config.id, method: ctx.method, url: url.toString(), headers,
    queryParams: query, formParams: form, body: actualBody, logicalBody: ctx.logicalBody,
    sign, signString, sortedEntries, algorithm: algorithm || ctx.config.signatureAlgorithm,
    computedValues, sentAt: Number(ctx.payload.sentAt) || Date.now(),
    pathParams: extractPathParameters(ctx.payload.urlTemplate || '', ctx.payload.urlBase)
  };
  const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
  snapshot.curl = [`curl --request ${snapshot.method} ${quote(snapshot.url)}`, ...Object.entries(headers).map(([key, value]) => `  --header ${quote(key + ': ' + value)}`), ...(actualBody ? [`  --data-raw ${quote(actualBody)}`] : [])].join(' \\\n');
  return snapshot;
}
