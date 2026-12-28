const digest = (id, name, group = '摘要', extra = {}) => ({ id, name, group, page: 'encrypt', kind: 'digest', ...extra });
export const ALGORITHMS = [
  { id: 'url-encode', name: 'URL 编码', group: 'URL', page: 'encrypt', kind: 'url' },
  { id: 'url-decode', name: 'URL 解码', group: 'URL', page: 'decrypt', kind: 'url' },
  digest('md5', 'MD5'),
  digest('sha1', 'SHA-1'),
  ...[224, 256, 384, 512].map(n => digest('sha' + n, 'SHA-' + n, 'SHA-2')),
  digest('sha512-224', 'SHA-512/224', 'SHA-2'),
  digest('sha512-256', 'SHA-512/256', 'SHA-2'),
  ...[224, 256, 384, 512].map(n => digest('sha3-' + n, 'SHA3-' + n, 'SHA-3')),
  ...[128, 256].map(n => digest('shake' + n, 'SHAKE' + n, 'SHAKE')),
  ...[224, 256, 384, 512].map(n => digest('keccak' + n, 'Keccak-' + n, 'Keccak')),
  digest('sm3', 'SM3', '国密摘要'),
  ...[
    ['md5','MD5'], ['sha1','SHA1'], ...[224,256,384,512].map(n => ['sha' + n, 'SHA' + n]),
    ['sha512-224','SHA512/224'], ['sha512-256','SHA512/256'],
    ...[224,256,384,512].map(n => ['sha3-' + n, 'SHA3-' + n]), ['sm3','SM3'],
    ...[224,256,384,512].map(n => ['keccak' + n, 'Keccak-' + n])
  ].map(([hash, name]) => ({ id: 'hmac-' + hash, name: 'HMAC-' + name, group: 'HMAC', page: 'encrypt', kind: 'hmac', hash })),
  ...['base64', 'hex'].flatMap(id => ['encrypt', 'decrypt'].map(page => ({
    id: id + '-' + page, name: (id === 'base64' ? 'Base64' : 'Hex') + (page === 'encrypt' ? ' 编码' : ' 解码'),
    group: page === 'encrypt' ? '编码' : '解码', page, kind: id
  }))),
  ...['aes', 'sm4', 'rsa', 'sm2'].flatMap(id => ['encrypt', 'decrypt'].map(page => ({
    id: id + '-' + page, name: id.toUpperCase() + (page === 'encrypt' ? ' 加密' : ' 解密'),
    group: id === 'aes' || id === 'sm4' ? '对称加密' : '非对称加密', page, kind: id
  }))),
  ...['rsa', 'sm2'].flatMap(id => ['sign', 'verify'].map(op => ({
    id: id + '-' + op, name: id.toUpperCase() + (op === 'sign' ? ' 签名' : ' 验签'),
    group: '数字签名', page: op === 'sign' ? 'encrypt' : 'decrypt', kind: id, operation: op
  })))
];
export const algorithmById = id => ALGORITHMS.find(item => item.id === id);
export function defaultParameters(id) {
  const a = algorithmById(id);
  if (!a) return {};
  if (a.kind === 'url') return { variant: 'component' };
  if (a.kind === 'digest') return { format: 'hex', letterCase: 'lower', length: 32, slice: 'middle' };
  if (a.kind === 'hmac') return { key: '', keyFormat: 'utf8', format: 'hex', letterCase: 'lower' };
  if (a.kind === 'base64') return { variant: 'standard', padding: true };
  if (a.kind === 'hex') return { letterCase: 'lower' };
  if (a.kind === 'aes' || a.kind === 'sm4') return {
    mode: a.kind === 'aes' ? 'gcm' : 'cbc', bits: 256, key: '', keyFormat: 'hex',
    iv: '', ivFormat: 'hex', autoIv: true, format: 'base64', aad: '', padding: 'pkcs7', tag: ''
  };
  if (a.kind === 'rsa' || a.kind === 'sm2') return {
    key: '', password: '', padding: 'oaep', hash: 'sha256', format: 'base64',
    order: 'c1c3c2', userId: '1234567812345678', signature: '', keyBits: 3072, prefix: true
  };
  return {};
}
