import { jdSpApiPlatform } from './jd-sp-api/renderer/manifest.js';

const PLATFORMS = new Map([[jdSpApiPlatform.id, jdSpApiPlatform]]);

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
