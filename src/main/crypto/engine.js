import * as crypto from 'node:crypto';
import { keccak_224, keccak_256, keccak_384, keccak_512 } from '@noble/hashes/sha3.js';
import * as sha2 from '@noble/hashes/sha2.js';
import * as sha3 from '@noble/hashes/sha3.js';
import { md5, sha1 } from '@noble/hashes/legacy.js';
import smCrypto from 'sm-crypto';
import { algorithmById, defaultParameters } from '../../shared/crypto/catalog.js';

const { sm2, sm3, sm4 } = smCrypto;
const portableHashes = { md5, sha1, sha224: sha2.sha224, sha256: sha2.sha256, sha384: sha2.sha384,
  sha512: sha2.sha512, 'sha512-224': sha2.sha512_224, 'sha512-256': sha2.sha512_256,
  'sha3-224': sha3.sha3_224, 'sha3-256': sha3.sha3_256, 'sha3-384': sha3.sha3_384,
  'sha3-512': sha3.sha3_512, shake128: sha3.shake128, shake256: sha3.shake256 };
const keccaks = { keccak224: keccak_224, keccak256: keccak_256, keccak384: keccak_384, keccak512: keccak_512 };
const hashNames = { 'sha3-224': 'sha3-224', 'sha3-256': 'sha3-256', 'sha3-384': 'sha3-384', 'sha3-512': 'sha3-512',
  shake128: 'shake128', shake256: 'shake256', 'sha512-224': 'sha512-224', 'sha512-256': 'sha512-256' };
const fail = message => { throw new Error(message); };
const requireChoice = (value, choices, label) => choices.includes(value) ? value : fail(label + '不支持');
export function decodeInput(text, format = 'utf8') {
  const s = String(text ?? '');
  if (format === 'utf8') return Buffer.from(s, 'utf8');
  if (format === 'hex') {
    const clean = s.replace(/\s/g, '');
    if (clean.length % 2 || !/^[\da-f]*$/i.test(clean)) fail('Hex 必须由偶数个十六进制字符组成');
    return Buffer.from(clean, 'hex');
  }
  if (format === 'base64' || format === 'base64url') {
    const clean = s.replace(/\s/g, '');
    const pattern = format === 'base64' ? /^[A-Za-z0-9+/]*={0,2}$/ : /^[A-Za-z0-9_-]*={0,2}$/;
    if (!pattern.test(clean) || clean.length % 4 === 1 || (clean.includes('=') && clean.length % 4 !== 0)) fail('Base64 格式无效');
    const bytes = Buffer.from(clean, format);
    if (bytes.toString(format).replace(/=+$/, '') !== clean.replace(/=+$/, '')) fail('Base64 格式无效');
    return bytes;
  }
  fail('不支持的输入格式');
}
function encode(bytes, format = 'hex', letterCase = 'lower', padding = true) {
  requireChoice(format, ['hex', 'base64', 'base64url', 'utf8'], '输出格式');
  let text = Buffer.from(bytes).toString(format === 'utf8' ? 'utf8' : format === 'base64url' ? 'base64' : format);
  if (format === 'hex' && letterCase === 'upper') text = text.toUpperCase();
  if (format === 'base64url') text = text.replace(/\+/g, '-').replace(/\//g, '_');
  if (!padding && (format === 'base64' || format === 'base64url')) text = text.replace(/=+$/, '');
  return text;
}
function keyBytes(p, kind) {
  const key = decodeInput(p.key, p.keyFormat || 'hex');
  const sizes = kind === 'sm4' ? [16] : [16, 24, 32];
  if (!sizes.includes(key.length)) fail((kind === 'sm4' ? 'SM4' : 'AES') + ' 密钥必须为 ' + sizes.join('、') + ' 字节之一');
  return key;
}
function result(text, bytes = null, preferred = 'text') { return { text, bytes, preferred }; }
function readPem(key, privateKey, password) {
  if (!key) fail(privateKey ? '请填写私钥' : '请填写公钥');
  try { return privateKey ? crypto.createPrivateKey({ key, passphrase: password || undefined }) : crypto.createPublicKey(key); }
  catch { fail(privateKey ? '私钥或私钥密码无效' : '公钥格式无效'); }
}
function sm2Key(key, privateKey) {
  const k = String(key || '').replace(/^0x/i, '').trim();
  if (privateKey ? !/^[\da-f]{64}$/i.test(k) : !/^(04[\da-f]{128}|0[23][\da-f]{64})$/i.test(k)) fail('SM2 密钥需使用有效的 Hex 格式');
  if (!privateKey && !sm2.verifyPublicKey(k)) fail('SM2 公钥无效');
  return k;
}
function symmetric(kind, decrypt, input, p, rawInput) {
  const key = keyBytes(p, kind);
  let mode = requireChoice(p.mode, kind === 'aes' ? ['gcm', 'cbc', 'ctr', 'ecb'] : ['cbc', 'ctr', 'ecb'], '模式');
  let payload = input;
  let iv = null, tag = null;
  let format = requireChoice(p.format || 'base64', ['hex', 'base64', 'base64url'], '密文格式');
  let envelope = null;
  if (decrypt && input.toString('utf8').trimStart().startsWith('{')) {
    try { envelope = JSON.parse(input.toString('utf8')); } catch { fail('完整结果 JSON 格式无效'); }
    if (envelope.version !== 1 || envelope.algorithm !== kind || !envelope.mode) fail('完整结果的算法或版本不匹配');
    mode = requireChoice(envelope.mode, kind === 'aes' ? ['gcm', 'cbc', 'ctr', 'ecb'] : ['cbc', 'ctr', 'ecb'], '模式');
    format = requireChoice(envelope.encoding, ['hex', 'base64', 'base64url'], '密文格式');
    payload = decodeInput(envelope.ciphertext, format);
    iv = envelope.iv ? decodeInput(envelope.iv, 'hex') : null;
    tag = envelope.tag ? decodeInput(envelope.tag, 'hex') : null;
  }
  if (decrypt && !envelope && !rawInput) payload = decodeInput(input.toString('utf8'), format);
  const ivLength = mode === 'gcm' ? 12 : mode === 'ecb' ? 0 : 16;
  if (!iv && ivLength) {
    if (!decrypt && p.autoIv !== false) iv = crypto.randomBytes(ivLength);
    else iv = decodeInput(p.iv || '', p.ivFormat || 'hex');
  }
  if (ivLength && iv?.length !== ivLength) fail('当前模式需要 ' + ivLength + ' 字节的 IV 或 Nonce');
  const name = kind === 'aes' ? 'aes-' + key.length * 8 + '-' + mode : 'sm4-' + mode;
  if (kind !== 'sm4' && !crypto.getCiphers().includes(name)) fail('当前 Electron 运行时不支持 ' + name);
  if (envelope?.padding) p = { ...p, padding: envelope.padding };
  if (kind === 'sm4' && !crypto.getCiphers().includes(name)) {
    let bytes;
    if (mode === 'ctr') {
      const counter = Buffer.from(iv);
      const counters = Buffer.alloc(Math.ceil(payload.length / 16) * 16);
      for (let offset = 0; offset < counters.length; offset += 16) {
        counter.copy(counters, offset);
        for (let j = 15; j >= 0; j--) { counter[j] = (counter[j] + 1) & 255; if (counter[j]) break; }
      }
      const stream = sm4.encrypt(Array.from(counters), Array.from(key), { padding: 'none', output: 'array' });
      bytes = Buffer.from(payload.map((v, i) => v ^ stream[i]));
    } else {
      const options = { mode, padding: 'none', output: 'array', ...(ivLength ? { iv: Array.from(iv) } : {}) };
      let data = payload;
      if (!decrypt && p.padding !== 'none') {
        const n = 16 - data.length % 16;
        data = Buffer.concat([data, Buffer.alloc(n, n)]);
      }
      if (data.length % 16 || (decrypt && !data.length)) fail('SM4 分组长度无效');
      bytes = Buffer.from(sm4[decrypt ? 'decrypt' : 'encrypt'](Array.from(data), Array.from(key), options));
      if (decrypt && p.padding !== 'none') {
        const n = bytes[bytes.length - 1];
        if (n < 1 || n > 16 || !bytes.subarray(bytes.length - n).every(v => v === n)) fail('解密失败，请检查密钥和填充');
        bytes = bytes.subarray(0, bytes.length - n);
      }
    }
    if (decrypt) return result(bytes.toString('utf8'), bytes, 'bytes');
    const pack = { version: 1, algorithm: kind, mode, encoding: format, ciphertext: encode(bytes, format) };
    if (ivLength) pack.iv = iv.toString('hex');
    if (p.padding === 'none') pack.padding = 'none';
    return result(JSON.stringify(pack), bytes, 'text');
  }
  const cipher = decrypt ? crypto.createDecipheriv(name, key, ivLength ? iv : null) : crypto.createCipheriv(name, key, ivLength ? iv : null);
  if (mode === 'gcm') {
    const aad = Buffer.from(envelope?.aad ?? p.aad ?? '', 'utf8');
    if (aad.length) cipher.setAAD(aad);
    if (decrypt) {
      tag ||= decodeInput(p.tag || '', p.tagFormat || 'hex');
      if (tag.length !== 16) fail('GCM 认证标签必须为 16 字节');
      cipher.setAuthTag(tag);
    }
  }
  if ((mode === 'cbc' || mode === 'ecb') && p.padding === 'none') cipher.setAutoPadding(false);
  let output;
  try { output = Buffer.concat([cipher.update(payload), cipher.final()]); }
  catch { fail(decrypt ? '解密失败，请检查密钥、密文和认证参数' : '加密失败，请检查数据长度和填充方式'); }
  if (decrypt) return result(output.toString('utf8'), output, 'bytes');
  const pack = { version: 1, algorithm: kind, mode, encoding: format, ciphertext: encode(output, format) };
  if (ivLength) pack.iv = iv.toString('hex');
  if (mode === 'gcm') { pack.tag = cipher.getAuthTag().toString('hex'); if (p.aad) pack.aad = p.aad; }
  if ((mode === 'cbc' || mode === 'ecb') && p.padding === 'none') pack.padding = 'none';
  return result(JSON.stringify(pack), output, 'text');
}
function asymmetric(kind, operation, input, p, rawInput) {
  const decrypt = operation === 'decrypt';
  const sign = operation === 'sign';
  const verify = operation === 'verify';
  if (kind === 'sm2') {
    const key = sm2Key(p.key, decrypt || sign);
    if (sign) {
      const sig = sm2.doSignature(Array.from(input), key, { hash: true, der: true, userId: p.userId });
      return result(encode(Buffer.from(sig, 'hex'), p.format || 'base64'));
    }
    if (verify) {
      const sig = decodeInput(p.signature || '', p.format || 'base64').toString('hex');
      return result(String(sm2.doVerifySignature(Array.from(input), sig, key, { hash: true, der: true, userId: p.userId })));
    }
    if (decrypt) {
      let hex = (rawInput ? input : decodeInput(input.toString('utf8'), p.format || 'base64')).toString('hex');
      if (p.prefix === true && hex.startsWith('04')) hex = hex.slice(2);
      const out = sm2.doDecrypt(hex, key, p.order === 'c1c2c3' ? 0 : 1, { output: 'array' });
      if (!out.length && hex.length > 0) fail('SM2 解密失败，请检查私钥和密文');
      const bytes = Buffer.from(out);
      return result(bytes.toString('utf8'), bytes, 'bytes');
    }
    const hex = sm2.doEncrypt(Array.from(input), key, p.order === 'c1c2c3' ? 0 : 1);
    const bytes = Buffer.from((p.prefix ? '04' : '') + hex, 'hex');
    return result(encode(bytes, p.format || 'base64'), bytes);
  }
  const key = readPem(p.key, decrypt || sign, p.password);
  if (key.asymmetricKeyType !== 'rsa' && key.asymmetricKeyType !== 'rsa-pss') fail('请输入 RSA 密钥');
  if (sign || verify) {
    const hash = requireChoice(p.hash || 'sha256', ['sha1','sha224','sha256','sha384','sha512'], '摘要算法');
    const opts = { key, padding: p.padding === 'pkcs1' ? crypto.constants.RSA_PKCS1_PADDING : crypto.constants.RSA_PKCS1_PSS_PADDING };
    if (opts.padding === crypto.constants.RSA_PKCS1_PSS_PADDING) opts.saltLength = crypto.constants.RSA_PSS_SALTLEN_DIGEST;
    if (sign) return result(encode(crypto.sign(hash, input, opts), p.format || 'base64'));
    return result(String(crypto.verify(hash, input, opts, decodeInput(p.signature || '', p.format || 'base64'))));
  }
  const padding = p.padding === 'pkcs1' ? crypto.constants.RSA_PKCS1_PADDING : crypto.constants.RSA_PKCS1_OAEP_PADDING;
  const opts = { key, padding };
  if (padding === crypto.constants.RSA_PKCS1_OAEP_PADDING) opts.oaepHash = requireChoice(p.hash || 'sha256', ['sha1','sha224','sha256','sha384','sha512'], 'OAEP 摘要');
  if (decrypt) {
    const ciphertext = rawInput ? input : decodeInput(input.toString('utf8'), p.format || 'base64');
    let bytes;
    try { bytes = crypto.privateDecrypt(opts, ciphertext); } catch { fail('RSA 解密失败，请检查私钥、填充和密文'); }
    return result(bytes.toString('utf8'), bytes, 'bytes');
  }
  let bytes;
  try { bytes = crypto.publicEncrypt(opts, input); }
  catch { fail('RSA 加密失败，请检查公钥、填充方式和明文字节长度'); }
  return result(encode(bytes, p.format || 'base64'), bytes);
}
export function executeStep(id, input, parameters = {}, rawInput = false) {
  const a = algorithmById(id);
  if (!a) fail('未知算法');
  const p = { ...defaultParameters(id), ...parameters };
  if (a.kind === 'url') {
    const variant = requireChoice(p.variant, ['component', 'uri', 'form'], 'URL 处理方式');
    const text = input.toString('utf8');
    let output;
    try {
      if (a.page === 'encrypt') {
        output = variant === 'uri' ? encodeURI(text) : variant === 'form'
          ? new URLSearchParams({ v: text }).toString().slice(2) : encodeURIComponent(text);
      } else {
        output = variant === 'uri' ? decodeURI(text) : decodeURIComponent(variant === 'form' ? text.replace(/\+/g, ' ') : text);
      }
    } catch {
      fail(a.page === 'decrypt' ? 'URL 编码无效，请检查百分号转义和 UTF-8 字节' : '输入包含无法编码的字符');
    }
    return result(output, Buffer.from(output, 'utf8'));
  }
  if (a.kind === 'hmac') {
    const key = decodeInput(p.key, p.keyFormat || 'utf8');
    if (!key.length) fail('请填写 HMAC 密钥');
    const hash = a.hash;
    const portable = keccaks[hash] || portableHashes[hash] || (hash === 'sm3' ? data => Buffer.from(sm3(Array.from(data)), 'hex') : null);
    const name = hashNames[hash] || hash;
    let bytes;
    if (crypto.getHashes().includes(name)) bytes = crypto.createHmac(name, key).update(input).digest();
    else {
      if (!portable) fail('当前运行时不支持该 HMAC 算法');
      const block = /^(sha384|sha512|sha512-224|sha512-256)$/.test(hash) ? 128
        : /^(sha3-|keccak)/.test(hash) ? ({ 224: 144, 256: 136, 384: 104, 512: 72 }[hash.match(/\d+$/)[0]]) : 64;
      let k = Buffer.from(key.length > block ? portable(key) : key);
      const padded = Buffer.alloc(block); k.copy(padded);
      const inner = Buffer.from(padded.map(v => v ^ 0x36)), outer = Buffer.from(padded.map(v => v ^ 0x5c));
      bytes = Buffer.from(portable(Buffer.concat([outer, Buffer.from(portable(Buffer.concat([inner, input])))])));
    }
    return result(encode(bytes, p.format === 'base64' ? 'base64' : 'hex', p.letterCase), bytes);
  }
  if (a.kind === 'digest') {
    let bytes;
    if (keccaks[id]) bytes = Buffer.from(keccaks[id](input));
    else {
      const opts = id.startsWith('shake') ? { outputLength: Number(p.length) } : undefined;
      if (opts && (!Number.isInteger(opts.outputLength) || opts.outputLength < 1 || opts.outputLength > 65536)) fail('SHAKE 输出长度应为 1 至 65536 字节');
      const name = hashNames[id] || id;
      if (crypto.getHashes().includes(name)) bytes = crypto.createHash(name, opts).update(input).digest();
      else if (portableHashes[name]) bytes = Buffer.from(portableHashes[name](input, opts ? { dkLen: opts.outputLength } : undefined));
      else if (id === 'sm3') bytes = Buffer.from(sm3(Array.from(input)), 'hex');
      else fail('当前运行时不支持该摘要算法');
    }
    let text = encode(bytes, p.format === 'base64' ? 'base64' : 'hex', p.letterCase);
    if (id === 'md5' && Number(p.length) === 16) {
      const start = p.slice === 'first' ? 0 : p.slice === 'last' ? 16 : 8;
      text = encode(bytes, 'hex', p.letterCase).slice(start, start + 16);
    }
    return result(text, id === 'md5' && Number(p.length) === 16 ? Buffer.from(text, 'hex') : bytes);
  }
  if (a.kind === 'base64' || a.kind === 'hex') {
    if (a.page === 'decrypt') {
      const fmt = a.kind === 'hex' ? 'hex' : p.variant === 'url' ? 'base64url' : 'base64';
      const bytes = decodeInput(input.toString('utf8'), fmt);
      return result(bytes.toString('utf8'), bytes, 'bytes');
    }
    const fmt = a.kind === 'hex' ? 'hex' : p.variant === 'url' ? 'base64url' : 'base64';
    const text = encode(input, fmt, p.letterCase, p.padding !== false);
    return result(text, Buffer.from(text, 'utf8'));
  }
  if (a.kind === 'aes' || a.kind === 'sm4') return symmetric(a.kind, a.page === 'decrypt', input, p, rawInput);
  return asymmetric(a.kind, a.operation || a.page, input, p, rawInput);
}
export function runPipeline({ input = '', inputFormat = 'utf8', steps = [] }) {
  if (typeof input !== 'string' || Buffer.byteLength(input) > 4 * 1024 * 1024) fail('输入最多 4 MB');
  if (!Array.isArray(steps) || steps.length > 30) fail('最多支持 30 个步骤');
  let previous = null;
  const results = [];
  for (const step of steps) {
    try {
      const source = previous ? (step.source === 'bytes' || (!step.source && previous.preferred === 'bytes') ? previous.bytes : Buffer.from(previous.text, 'utf8')) : decodeInput(input, inputFormat);
      if (!source) fail('上一步没有可用的字节结果');
      const rawInput = previous
        ? step.source === 'bytes' || (!step.source && previous.preferred === 'bytes')
        : inputFormat !== 'utf8';
      previous = executeStep(step.algorithm, source, step.parameters, rawInput);
      if (previous.text.length > 12 * 1024 * 1024) fail('结果过大');
      results.push({ id: step.id, text: previous.text, byteLength: previous.bytes?.length ?? 0,
        hex: previous.bytes ? encode(previous.bytes, 'hex') : '', base64: previous.bytes ? encode(previous.bytes, 'base64') : '' });
    } catch (error) {
      return { results, error: { id: step.id, message: String(error.message || '计算失败').slice(0, 180) } };
    }
  }
  return { results, error: null };
}
export async function generateKeys({ kind, bits = 3072 }) {
  if (kind === 'sm2') return sm2.generateKeyPairHex();
  if (kind !== 'rsa' || ![2048, 3072, 4096].includes(Number(bits))) fail('密钥类型或长度不支持');
  return new Promise((resolve, reject) => crypto.generateKeyPair('rsa', {
    modulusLength: Number(bits), publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  }, (error, publicKey, privateKey) => error ? reject(error) : resolve({ publicKey, privateKey })));
}
