import { prepareJdRequest } from '../../platforms/jd-sp-api/main/signer.js';
import { prepareLogisticsRequest } from '../../platforms/jd-logistics-cloud/main/signer.js';
import { prepareDouyinRequest } from '../../platforms/douyin/main/signer.js';
import { preparePinduoduoRequest } from '../../platforms/pinduoduo/main/signer.js';
import { prepareCainiaoRequest } from '../../platforms/cainiao/main/signer.js';
import { prepareMeituanRequest } from '../../platforms/meituan/main/signer.js';
import { prepareVipshopRequest } from '../../platforms/vipshop/main/signer.js';
import { prepareKuaishouRequest } from '../../platforms/kuaishou/main/signer.js';
import { prepareXiaohongshuRequest } from '../../platforms/xiaohongshu/main/signer.js';
import { prepareWeixinRequest } from '../../platforms/weixin/main/signer.js';
import { prepareAikucunRequest } from '../../platforms/aikucun/main/signer.js';
import { prepareYouzanRequest } from '../../platforms/youzan/main/signer.js';

const SIGNERS = new Map([
  ['jd-sp-api', prepareJdRequest],
  ['jd-logistics-cloud', prepareLogisticsRequest],
  ['douyin', prepareDouyinRequest], ['pinduoduo', preparePinduoduoRequest],
  ['cainiao', prepareCainiaoRequest], ['meituan', prepareMeituanRequest],
  ['vipshop', prepareVipshopRequest], ['kuaishou', prepareKuaishouRequest],
  ['xiaohongshu', prepareXiaohongshuRequest], ['weixin', prepareWeixinRequest],
  ['aikucun', prepareAikucunRequest], ['youzan', prepareYouzanRequest]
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
