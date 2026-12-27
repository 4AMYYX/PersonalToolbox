// Protocol rules belong to this platform. No SP-API signing rules are reused.
import { HTTP_METHODS } from '../../shared/http-methods.js';

export const NO_BODY_METHODS = new Set(['GET', 'HEAD', 'TRACE']);
export const PLATFORM_ID = 'jd-logistics-cloud';
// Electron's BoringSSL does not expose SM3. Do not offer an unusable choice.
export const ALGORITHMS = Object.freeze(['md5-salt', 'HMacSHA1', 'HMacSHA256', 'HMacSHA512', 'HMacMD5']);
export const SYSTEM_KEYS = Object.freeze({
  lopDn: 'LOP-DN', token: 'access_token', appKey: 'app_key', path: 'method',
  body: 'param_json', timestamp: 'timestamp', version: 'v', algorithm: 'algorithm', sign: 'sign', secret: 'secret'
});

export function validTimestamp(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(value ?? ''));
  if (!m) return false;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
    && date.getUTCHours() === h && date.getUTCMinutes() === mi && date.getUTCSeconds() === s;
}

export function validateRequest({ method, urlBase, headerRows = [], queryRows = [], body, contentType }) {
  const normalizedMethod = String(method || 'POST').toUpperCase();
  if (!HTTP_METHODS.includes(normalizedMethod)) throw new Error('不支持的请求方法');
  const url = new URL(urlBase);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('请求基础地址无效，公共参数请在请求参数区填写');
  }
  const seen = new Set();
  for (const row of queryRows) {
    const key = String(row?.key ?? '');
    if (!key.trim() && row?.enabled === false) continue;
    if (!key.trim() || seen.has(key)) throw new Error(`请求参数名称为空或重复：${key}`);
    seen.add(key);
    const reserved = [...Object.values(SYSTEM_KEYS), 'app_secret'];
    const canonical = reserved.find((name) => name.toLowerCase() === key.toLowerCase());
    if (canonical && (key !== canonical || key === 'app_secret')) throw new Error(`保留参数名称无效：${key}`);
    // Reserved names cannot be introduced as extra, ambiguous custom fields.
    if (Object.values(SYSTEM_KEYS).includes(key) && row.fieldId && SYSTEM_KEYS[row.fieldId] !== key) throw new Error(`系统参数名称不匹配：${key}`);
  }
  const get = (key) => String(queryRows.find((row) => row.key === key)?.value ?? '');
  for (const key of ['access_token', 'app_key', 'secret', 'LOP-DN']) {
    if (!get(key).trim()) throw new Error(`请先填写 ${key}`);
  }
  for (const key of ['access_token', 'app_key', 'LOP-DN', 'timestamp', 'v', 'algorithm']) {
    if (queryRows.find((row) => row.key === key)?.enabled === false) throw new Error(`必需参数不能忽略：${key}`);
  }
  if (!validTimestamp(get('timestamp'))) throw new Error('timestamp 必须是有效的北京时间 yyyy-MM-dd HH:mm:ss');
  if (get('v') !== '2.0') throw new Error('API 协议版本 v 必须为 2.0');
  if (!ALGORITHMS.includes(get('algorithm') || 'md5-salt')) throw new Error('不支持的签名算法');
  if (!NO_BODY_METHODS.has(normalizedMethod)) {
    if (!/^application\/json(?:\s*;|$)/i.test(contentType || '')) throw new Error('京东物流云请求体需使用 application/json');
    let parsed;
    try { parsed = JSON.parse(String(body ?? '')); } catch { throw new Error('请求报文必须是有效的 JSON 数组'); }
    if (!Array.isArray(parsed) || !parsed.length) throw new Error('请求报文最外层必须是非空 JSON 数组 []');
  }
  const reservedHeaders = new Set([...Object.values(SYSTEM_KEYS), 'app_secret'].map((key) => key.toLowerCase()));
  for (const row of headerRows) {
    if (row?.enabled === false) continue;
    const key = String(row?.key ?? '');
    if (reservedHeaders.has(key.toLowerCase())) throw new Error(`公共参数 ${key} 请在请求参数区填写，不要重复放入请求头`);
    if (!key.trim() || /[\r\n]/.test(key + String(row.value ?? ''))) throw new Error('请求头名称为空或包含换行符');
  }
}
