import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_INFO_PATH = path.join(__dirname, '..', 'build-info.json');

let cached = null;

/**
 * 构建元数据由 scripts/build-info.mjs 在打包前生成。
 * 版本号始终以 package.json（即 app.getVersion()）为准，避免两者不一致。
 */
export function getBuildInfo() {
  if (cached) return cached;
  let info = { version: app.getVersion(), commit: 'dev', builtAt: null, channel: 'dev' };
  try {
    const raw = JSON.parse(fs.readFileSync(BUILD_INFO_PATH, 'utf8'));
    info = { ...info, ...raw, version: app.getVersion() };
  } catch {
    /* 开发环境未生成时使用兜底值 */
  }
  cached = info;
  return cached;
}

export function getAppInfo() {
  const build = getBuildInfo();
  return {
    name: '个人工具箱',
    productName: 'PersonalToolbox',
    version: app.getVersion(),
    commit: build.commit || 'dev',
    builtAt: build.builtAt || null,
    channel: build.channel || 'dev',
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    userDataPath: app.getPath('userData')
  };
}
