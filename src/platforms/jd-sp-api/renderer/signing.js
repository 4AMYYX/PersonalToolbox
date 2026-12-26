/**
 * JOS 签名算法（纯函数，可被 Node 单测直接 import）。
 *
 * signStr = AppSecret
 *         + 按参数名 ASCII 升序拼接签名参数名和值
 *         + AppSecret
 * 固定参数为 Access-Token、App-Key、Timestamp；非空 body 和 Query 参数按同一规则排序。
 * X-JOS-Sign = MD5(signStr).toUpperCase()
 *
 * 网关验签前会剥掉报文中的 \r \n（空格、tab 保留），所以签名用的 body
 * 必须是去掉换行后的版本。
 */

function utf8Bytes(input) {
  const out = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return out;
}

const MD5_T = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) | 0);
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];

export function md5HexUpper(input) {
  const message = utf8Bytes(String(input));
  const bitLength = message.length * 8;
  const total = ((message.length + 9 + 63) >> 6) << 6;
  const buffer = new Uint8Array(total);
  buffer.set(message);
  buffer[message.length] = 0x80;

  const view = new DataView(buffer.buffer);
  view.setUint32(total - 8, bitLength >>> 0, true);
  view.setUint32(total - 4, Math.floor(bitLength / 4294967296), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89 | 0;
  let c0 = 0x98badcfe | 0;
  let d0 = 0x10325476;
  const words = new Int32Array(16);

  for (let offset = 0; offset < total; offset += 64) {
    for (let i = 0; i < 16; i += 1) words[i] = view.getInt32(offset + i * 4, true);

    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let i = 0; i < 64; i += 1) {
      let f;
      let g;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      f = (f + a + MD5_T[i] + words[g]) | 0;
      a = d;
      d = c;
      c = b;
      const shift = MD5_S[i];
      b = (b + (((f << shift) | (f >>> (32 - shift))) | 0)) | 0;
    }

    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const littleEndianHex = (value) => {
    let result = '';
    for (let i = 0; i < 4; i += 1) result += ((value >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    return result;
  };

  return (littleEndianHex(a0) + littleEndianHex(b0) + littleEndianHex(c0) + littleEndianHex(d0)).toUpperCase();
}

export function stripNewlines(value) {
  return String(value).replace(/[\r\n]/g, '');
}

/** 只有合法 JSON 才去换行（JSON 字符串内部不会出现裸换行，删除不破坏语义）。 */
export function effectiveBody(body) {
  const text = String(body == null ? '' : body);
  if (!text) return '';
  try {
    JSON.parse(text);
  } catch {
    return text;
  }
  return stripNewlines(text);
}

function compareParameterNames(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function buildSignEntries({ token = '', appKey = '', timestamp = '', body = '', queryParams = [], pathParams = [] }) {
  const entries = [
    { key: 'X-JOS-Access-Token', value: String(token ?? ''), source: 'header' },
    { key: 'X-JOS-App-Key', value: String(appKey ?? ''), source: 'header' },
    { key: 'X-JOS-Timestamp', value: String(timestamp ?? ''), source: 'header' }
  ];

  if (body) entries.push({ key: 'body', value: String(body), source: 'body' });

  if (Array.isArray(queryParams)) {
    for (const param of queryParams) {
      if (!param || typeof param !== 'object') continue;
      entries.push({
        key: String(param.key ?? ''),
        value: String(param.value ?? ''),
        source: 'query'
      });
    }
  }

  for (const { key, value } of pathParams) entries.push({ key: String(key), value: String(value), source: 'path' });
  // String comparison is deliberately locale-independent: for ASCII names this
  // follows byte order, including uppercase letters before lowercase letters.
  return entries
    .map((entry, index) => ({ ...entry, index }))
    .sort((left, right) => compareParameterNames(left.key, right.key) || left.index - right.index)
    .map(({ index, ...entry }) => entry);
}

export function buildSignString({ secret = '', token = '', appKey = '', timestamp = '', body = '', queryParams = [], pathParams = [] }) {
  const entries = buildSignEntries({ token, appKey, timestamp, body, queryParams, pathParams });
  return String(secret ?? '') + entries.map(({ key, value }) => key + value).join('') + String(secret ?? '');
}

export function buildHeaders({ token = '', appKey = '', identity = '', body = '' }, timestamp, sign) {
  const headers = {
    'X-JOS-Access-Token': token,
    'X-JOS-App-Key': appKey,
    'X-JOS-Timestamp': timestamp,
    'X-JOS-Sign': sign,
    'X-JOS-Sign-Method': 'md5'
  };
  if (body) headers['X-JOS-Content-Type'] = 'application/json; charset=utf-8';
  if (identity) headers['X-JOS-Request-Identity'] = identity;
  headers.Accept = 'application/json';
  if (body) headers['Content-Type'] = 'application/json';
  return headers;
}

/**
 * 一次性生成时间戳、签名串、签名与实际发送的 body。
 * GET/HEAD/TRACE 不发送 body，签名串里也不含 body 段。
 */
export function signRequest(params, timestamp = Date.now()) {
  const method = String(params.method || 'POST').toUpperCase();
  const timestampText = String(timestamp);
  const body = ['GET', 'HEAD', 'TRACE'].includes(method) ? '' : effectiveBody(params.body);
  const signParams = {
    secret: params.secret || '',
    token: params.token || '',
    appKey: params.appKey || '',
    timestamp: timestampText,
    body,
    queryParams: params.queryParams,
    pathParams: params.pathParams
  };
  const sortedEntries = buildSignEntries(signParams);
  const signString = String(signParams.secret ?? '')
    + sortedEntries.map(({ key, value }) => key + value).join('')
    + String(signParams.secret ?? '');
  return {
    timestamp: timestampText,
    sign: md5HexUpper(signString),
    signString,
    body,
    sortedEntries
  };
}
