import { jdSpApiPlatform } from './jd-sp-api/renderer/manifest.js';
import { jdLogisticsCloudPlatform } from './jd-logistics-cloud/renderer/manifest.js';
import { platform as douyin } from './douyin/renderer/manifest.js';
import { platform as pinduoduo } from './pinduoduo/renderer/manifest.js';
import { platform as cainiao } from './cainiao/renderer/manifest.js';
import { platform as meituan } from './meituan/renderer/manifest.js';
import { platform as vipshop } from './vipshop/renderer/manifest.js';
import { platform as kuaishou } from './kuaishou/renderer/manifest.js';
import { platform as xiaohongshu } from './xiaohongshu/renderer/manifest.js';
import { platform as weixin } from './weixin/renderer/manifest.js';
import { platform as aikucun } from './aikucun/renderer/manifest.js';
import { platform as youzan } from './youzan/renderer/manifest.js';

const PLATFORMS = new Map([jdSpApiPlatform, jdLogisticsCloudPlatform, douyin, pinduoduo, cainiao, meituan, vipshop, kuaishou, xiaohongshu, weixin, aikucun, youzan].map((platform) => [platform.id, platform]));

export function getRendererPlatform(platformId) {
  const platform = PLATFORMS.get(String(platformId ?? ''));
  if (!platform) throw new Error(`没有可用的客户端平台模块：${String(platformId ?? '')}`);
  return platform;
}

export function getDefaultRendererPlatform() {
  const platform = PLATFORMS.values().next().value;
  if (!platform) throw new Error('没有注册客户端平台模块');
  return platform;
}

export function getRegisteredRendererPlatformIds() {
  return [...PLATFORMS.keys()];
}
