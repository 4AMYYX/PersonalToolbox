import { getDefaultRendererPlatform, getRendererPlatform } from '../../../platforms/renderer-registry.js';
import { extractPathParameters } from '../../../shared/path-parameters.js';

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
    if (headerKeys.has(normalized)) throw new Error('请求头存在重复名称：' + key);
    headerKeys.add(normalized);
  }

  const queryKeys = new Set();
  for (const row of queryRows) {
    const key = typeof row?.key === 'string' ? row.key : '';
    if (queryKeys.has(key)) throw new Error('请求参数中存在重复的 Key：' + (key || '(空 Key)'));
    queryKeys.add(key);
    if (row?.enabled !== false && !key.trim()) throw new Error('启用的请求参数缺少名称');
  }
}

function cloneRows(rows) {
  return rows.map((row) => row && typeof row === 'object' ? { ...row } : row);
}

/** Build the generic IPC envelope. Platform validation stays in its adapter. */
export function buildRequestPayload({
  platformId,
  apiId = '',
  method = 'POST',
  urlBase = '',
  urlTemplate = '',
  headerRows = [],
  queryRows = [],
  contentType = '',
  body = '',
  sentAt = Date.now()
} = {}) {
  const platform = platformId ? getRendererPlatform(platformId) : getDefaultRendererPlatform();
  validateRows(headerRows, queryRows);

  const normalizedMethod = String(method || 'POST').toUpperCase();
  if (!String(urlBase || '').trim()) throw new Error('请求地址无效，请输入有效的绝对 HTTP/HTTPS 地址。');
  extractPathParameters(urlTemplate, urlBase);
  platform.validateRequestPayload?.({ headerRows, queryRows, method: normalizedMethod, apiId, urlBase, contentType, body });

  return {
    platformId: platform.id,
    apiId: String(apiId ?? ''),
    method: normalizedMethod,
    urlBase: String(urlBase),
    ...(urlTemplate ? { urlTemplate: String(urlTemplate) } : {}),
    headerRows: cloneRows(headerRows),
    queryRows: cloneRows(queryRows),
    contentType: String(contentType ?? ''),
    body: String(body ?? ''),
    sentAt: Number(sentAt) || Date.now()
  };
}
