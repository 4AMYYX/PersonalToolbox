const INVALID_ROWS_MESSAGE = '请求参数必须是数组。';

function assertRows(rows) {
  if (!Array.isArray(rows)) {
    throw new TypeError(INVALID_ROWS_MESSAGE);
  }
}

function assertNoDuplicateKeys(rows) {
  const seen = new Set();

  for (const row of rows) {
    if (!row || typeof row.key !== 'string') continue;

    if (seen.has(row.key)) {
      throw new Error(`请求参数中存在重复的 Key：${row.key || '(空 Key)'}`);
    }
    seen.add(row.key);
  }
}

/**
 * Parse a URL search string into editable query rows.
 * URLSearchParams performs form-style decoding here (including + to space).
 *
 * @param {string} search A query string with or without its leading question mark.
 * @returns {{key: string, value: string, enabled: true}[]}
 */
export function parseQueryRows(search = '') {
  if (typeof search !== 'string') {
    throw new TypeError('查询参数必须是文本。');
  }

  const query = search.startsWith('?') ? search.slice(1) : search;
  const rows = [];
  const seen = new Set();

  for (const [key, value] of new URLSearchParams(query)) {
    if (seen.has(key)) {
      throw new Error(`地址中存在重复的查询参数：${key || '(空 Key)'}`);
    }
    seen.add(key);
    rows.push({ key, value, enabled: true });
  }

  return rows;
}

/**
 * Return enabled, well-formed query entries without changing their values.
 * Empty values are valid; empty or whitespace-only keys are not.
 *
 * @param {{key?: unknown, value?: unknown, enabled?: unknown}[]} rows
 * @returns {{key: string, value: string}[]}
 */
export function activeQueryEntries(rows) {
  assertRows(rows);

  return rows
    .filter((row) => row
      && row.enabled === true
      && typeof row.key === 'string'
      && row.key.trim() !== ''
      && typeof row.value === 'string')
    .map(({ key, value }) => ({ key, value }));
}

/**
 * Replace the URL's existing query with enabled rows, encoding values only for
 * transport. Every non-empty Key is checked for duplicates, including ignored
 * rows, so a hidden duplicate cannot become ambiguous when later enabled.
 *
 * @param {string} baseUrl An absolute HTTP or HTTPS URL.
 * @param {{key?: unknown, value?: unknown, enabled?: unknown}[]} rows
 * @returns {string}
 */
export function buildUrlWithQuery(baseUrl, rows) {
  if (typeof baseUrl !== 'string' || baseUrl.trim() === '') {
    throw new Error('请求地址无效，请输入有效的绝对 HTTP/HTTPS 地址。');
  }
  assertRows(rows);
  assertNoDuplicateKeys(rows);

  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error('请求地址无效，请输入有效的绝对 HTTP/HTTPS 地址。');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('请求地址只支持 HTTP 或 HTTPS 协议。');
  }

  const params = new URLSearchParams();
  for (const { key, value } of activeQueryEntries(rows)) {
    params.append(key, value);
  }

  url.search = params.toString();
  return url.toString();
}

/** Remove URL query and fragment before persisting a request-history entry. */
export function stripUrlQuery(urlText) {
  let url;
  try {
    url = new URL(String(urlText ?? ''));
  } catch {
    throw new Error('请求地址无效，无法保存到请求历史。');
  }
  url.search = '';
  url.hash = '';
  return url.toString();
}
