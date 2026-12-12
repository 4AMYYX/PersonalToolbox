import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { preparePlatformRequest } from './signers/index.js';

const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 5;
const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE']);

const DROP_REQUEST_HEADERS = /^(host|content-length|connection|transfer-encoding|proxy-connection|upgrade)$/i;

function friendlyNetworkError(error) {
  const map = {
    ENOTFOUND: '域名解析失败（ENOTFOUND），请检查网络或地址',
    EAI_AGAIN: 'DNS 暂时不可用（EAI_AGAIN），请稍后重试',
    ECONNREFUSED: '目标拒绝连接（ECONNREFUSED）',
    ECONNRESET: '连接被重置（ECONNRESET）',
    ETIMEDOUT: '连接超时（ETIMEDOUT）',
    EPIPE: '连接已断开（EPIPE）',
    CERT_HAS_EXPIRED: 'HTTPS 证书已过期，已拒绝连接',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'HTTPS 证书不受信任（自签名）',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'HTTPS 证书链不完整，已拒绝连接'
  };
  if (error && map[error.code]) return map[error.code];
  return (error && error.message) || String(error);
}

function normalizeHeaders(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    if (typeof rawKey !== 'string' || typeof rawValue !== 'string') continue;
    if (!rawKey || /[\r\n]/.test(rawKey) || /[\r\n]/.test(rawValue)) continue;
    if (DROP_REQUEST_HEADERS.test(rawKey)) continue;
    out[rawKey] = rawValue;
  }
  return out;
}

function hasHeader(headers, name) {
  return Object.keys(headers).some((key) => key.toLowerCase() === name);
}

function removeHeader(headers, name) {
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) delete headers[key];
  }
}

function decodeBody(buffer, encoding) {
  const value = String(encoding || '').toLowerCase().trim();
  if (!value || value === 'identity') return buffer;
  try {
    if (value === 'gzip' || value === 'x-gzip') return zlib.gunzipSync(buffer);
    if (value === 'deflate') {
      try {
        return zlib.inflateSync(buffer);
      } catch {
        return zlib.inflateRawSync(buffer);
      }
    }
    if (value === 'br') return zlib.brotliDecompressSync(buffer);
  } catch {
    /* 解压失败时回退原始内容 */
  }
  return buffer;
}

function rawRequest(target, { method, headers, body }) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(target);
    } catch {
      reject(new Error('请求地址不合法：' + target));
      return;
    }
    if (!/^https?:$/.test(url.protocol)) {
      reject(new Error('只支持 http / https 地址'));
      return;
    }
    if (url.username || url.password) {
      reject(new Error('请求地址不允许内嵌账号密码'));
      return;
    }

    const client = url.protocol === 'https:' ? https : http;
    const requestHeaders = { ...headers };
    const payload = body == null ? null : Buffer.from(body, 'utf8');
    const noBody = method === 'GET' || method === 'HEAD' || method === 'TRACE';
    if (payload && !noBody) requestHeaders['Content-Length'] = String(payload.length);
    else removeHeader(requestHeaders, 'content-length');

    const scope = { settled: false };
    const timer = setTimeout(() => {
      if (scope.settled) return;
      scope.settled = true;
      request.destroy(new Error(`请求超时（${Math.round(TIMEOUT_MS / 1000)}s）`));
    }, TIMEOUT_MS + 5000);

    const request = client.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: url.pathname + url.search,
        method,
        headers: requestHeaders,
        timeout: TIMEOUT_MS,
        servername: url.hostname
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            response.destroy(new Error('响应体超过 64 MB，已中断'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          if (scope.settled) return;
          scope.settled = true;
          clearTimeout(timer);
          const raw = Buffer.concat(chunks);
          resolve({
            status: response.statusCode || 0,
            statusText: response.statusMessage || '',
            headers: response.headers,
            body: decodeBody(raw, response.headers['content-encoding']),
            receivedBytes: raw.length
          });
        });
        response.on('error', (error) => {
          if (scope.settled) return;
          scope.settled = true;
          clearTimeout(timer);
          reject(new Error(friendlyNetworkError(error)));
        });
      }
    );

    request.on('timeout', () => {
      request.destroy(new Error(`请求超时（${Math.round(TIMEOUT_MS / 1000)}s）`));
    });
    request.on('error', (error) => {
      if (scope.settled) return;
      scope.settled = true;
      clearTimeout(timer);
      reject(new Error(friendlyNetworkError(error)));
    });

    if (payload && !noBody) request.write(payload);
    request.end();
  });
}

export async function forward(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('请求参数不合法');
  const requestSnapshot = payload.platformId ? preparePlatformRequest(payload) : null;
  const request = requestSnapshot || payload;
  if (typeof request.url !== 'string' || !request.url || request.url.length > 4096) {
    throw new Error('缺少合法的请求地址');
  }

  const method = String(request.method || 'POST').toUpperCase();
  if (!ALLOWED_METHODS.has(method)) throw new Error('不支持的请求方法：' + method);

  let body = request.body == null ? '' : String(request.body);
  if (Buffer.byteLength(body, 'utf8') > MAX_REQUEST_BYTES) throw new Error('请求体超过 8 MB');
  if (method === 'GET' || method === 'HEAD' || method === 'TRACE') body = '';

  const headers = normalizeHeaders(request.headers);
  if (!hasHeader(headers, 'accept-encoding')) headers['Accept-Encoding'] = 'gzip, deflate, br';

  const startedAt = Date.now();
  let currentUrl = request.url;
  let currentMethod = method;
  let currentBody = body;
  let redirects = 0;

  for (;;) {
    let response;
    try {
      response = await rawRequest(currentUrl, {
        method: currentMethod,
        headers,
        body: currentBody
      });
    } catch (error) {
      if (!requestSnapshot) throw error;
      return {
        ok: false,
        status: 0,
        statusText: '',
        headers: {},
        body: '',
        size: 0,
        receivedBytes: 0,
        ms: Date.now() - startedAt,
        finalUrl: currentUrl,
        redirected: redirects > 0,
        error: { message: friendlyNetworkError(error) },
        requestSnapshot
      };
    }

    const location = response.headers.location;
    const redirectStatus = [301, 302, 303, 307, 308].includes(response.status);
    if (redirectStatus && location && redirects < MAX_REDIRECTS) {
      const next = new URL(String(location), currentUrl);
      if (!/^https?:$/.test(next.protocol)) throw new Error('重定向到了不支持的协议');

      if (next.host !== new URL(currentUrl).host) {
        removeHeader(headers, 'authorization');
        removeHeader(headers, 'cookie');
        removeHeader(headers, 'proxy-authorization');
      }

      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && currentMethod !== 'GET' && currentMethod !== 'HEAD')
      ) {
        currentMethod = 'GET';
        currentBody = '';
        removeHeader(headers, 'content-type');
        removeHeader(headers, 'content-length');
      }

      currentUrl = next.toString();
      redirects += 1;
      continue;
    }

    const text = response.body.toString('utf8');
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
      body: text,
      size: Buffer.byteLength(text, 'utf8'),
      receivedBytes: response.receivedBytes,
      ms: Date.now() - startedAt,
      finalUrl: currentUrl,
      redirected: redirects > 0,
      ...(requestSnapshot ? { requestSnapshot } : {})
    };
  }
}
