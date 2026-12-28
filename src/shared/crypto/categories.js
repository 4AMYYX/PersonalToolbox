export const CRYPTO_CATEGORIES = {
  encrypt: ['编码', '摘要', 'SHA 系列', 'HMAC', '国密', '对称', '非对称', '签名'],
  decrypt: ['解码', '国密', '对称', '非对称', '验签']
};

export function categoryMatches(algorithm, category) {
  const { kind, operation, id } = algorithm;
  switch (category) {
    case '编码': case '解码': return ['url', 'base64', 'hex'].includes(kind);
    case '摘要': return kind === 'digest';
    case 'SHA 系列': return kind === 'digest' && id.startsWith('sha');
    case 'HMAC': return kind === 'hmac';
    case '国密': return id === 'sm3' || kind === 'sm4' || kind === 'sm2';
    case '对称': return !operation && ['aes', 'sm4'].includes(kind);
    case '非对称': return !operation && ['rsa', 'sm2'].includes(kind);
    case '签名': return operation === 'sign';
    case '验签': return operation === 'verify';
    default: return false;
  }
}

export function matchesAlgorithmSearch(algorithm, query) {
  const normalize = value => String(value).toLowerCase().replace(/[\s_\-/]/g, '');
  const needle = normalize(query);
  return !needle || [algorithm.name, algorithm.id, algorithm.group,
    ...CRYPTO_CATEGORIES[algorithm.page].filter(category => categoryMatches(algorithm, category))]
    .some(value => normalize(value).includes(needle));
}
