function cleanIpcError(error) {
  let message = String(error?.message || error || '未知错误');
  message = message.replace(/^Error invoking remote method '[^']+':\s*/i, '');
  message = message.replace(/^Error:\s*/i, '');
  return message;
}

export async function sendRequest(payload) {
  const startedAt = performance.now();
  try {
    const response = await window.toolbox.http.request(payload);
    return {
      ...response,
      ms: Number(response?.ms) || Math.round(performance.now() - startedAt)
    };
  } catch (error) {
    throw new Error(cleanIpcError(error));
  }
}

export function parseErrorList(text) {
  try {
    const data = JSON.parse(text);
    if (data && Array.isArray(data.errorList)) return data.errorList;
    if (data && data.error && (data.error.code || data.error.message)) return [data.error];
    if (data && data.code && data.message) return [{ code: data.code, message: data.message }];
  } catch {
    /* 非 JSON 响应 */
  }
  return [];
}

export function headerValue(headers, names) {
  if (!headers) return '';
  const lookup = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  for (const name of names) {
    const value = lookup.get(name.toLowerCase());
    if (value != null) return String(Array.isArray(value) ? value.join(', ') : value);
  }
  return '';
}

export function headerEntries(headers) {
  if (!headers) return [];
  return Object.entries(headers).map(([key, value]) => [
    key,
    Array.isArray(value) ? value.join(', ') : String(value)
  ]);
}

export function statusTone(status) {
  if (status >= 200 && status < 300) return 'ok';
  if (status >= 500 || status === 0) return 'err';
  return 'warn';
}
