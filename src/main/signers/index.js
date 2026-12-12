import { prepareJdRequest } from '../../platforms/jd-sp-api/main/signer.js';

const SIGNERS = new Map([
  ['jd-sp-api', prepareJdRequest]
]);

export function getPlatformSigner(platformId) {
  const signer = SIGNERS.get(String(platformId ?? ''));
  if (!signer) throw new Error(`不支持的平台：${String(platformId ?? '')}`);
  return signer;
}

export function preparePlatformRequest(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('请求参数不合法');
  return getPlatformSigner(payload.platformId)(payload);
}
