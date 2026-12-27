import { app, ipcMain, safeStorage } from 'electron';
import path from 'node:path';
import { EncryptedPlatformStore } from '../platform-data-store.js';
import { EXPANDED_PLATFORM_CONFIGS } from '../../platforms/expanded-platforms.js';

const stores = new Map();
const platformFields = new Map([
  ['jd-logistics-cloud', ['token', 'appKey', 'secret']],
  ...EXPANDED_PLATFORM_CONFIGS.map((config) => [config.id, config.auth.map((field) => field.fieldId)])
]);
async function decryptPlatformText(bytes) {
  if (typeof safeStorage.decryptStringAsync !== 'function') return safeStorage.decryptString(Buffer.from(bytes));
  for (let attempt = 0; attempt < 5; attempt++) {
    const decrypted = await safeStorage.decryptStringAsync(Buffer.from(bytes));
    if (typeof decrypted === 'string') return decrypted;
    if (!decrypted || typeof decrypted.result !== 'string') throw new Error('系统加密接口返回了无效的解密结果');
    if (!decrypted.shouldReEncrypt) return decrypted.result;
  }
  throw new Error('系统加密密钥轮换未能完成');
}
function getStore(id) {
  // Explicit allowlist prevents renderer-controlled filesystem paths.
  if (!platformFields.has(id)) throw new Error('未注册的平台数据空间');
  if (!stores.has(id)) stores.set(id, new EncryptedPlatformStore({
    file: () => path.join(app.getPath('userData'), 'platforms', `${id}.bin`),
    authorizationFieldIds: platformFields.get(id),
    available: async () => typeof safeStorage.isAsyncEncryptionAvailable === 'function'
      ? safeStorage.isAsyncEncryptionAvailable() : safeStorage.isEncryptionAvailable(),
    encrypt: async (text) => Buffer.from(typeof safeStorage.encryptStringAsync === 'function'
      ? await safeStorage.encryptStringAsync(text) : safeStorage.encryptString(text)),
    decrypt: decryptPlatformText
  }));
  return stores.get(id);
}
export function registerPlatformDataIpc() {
  ipcMain.handle('platform-state:action', (_event, id, action, input) => getStore(id).dispatch(action, input));
}
export async function clearPlatformData() { for (const id of platformFields.keys()) await getStore(id).dispatch('clear'); }
export async function platformDataInfo() {
  const infos = await Promise.all([...platformFields.keys()].map((id) => getStore(id).dispatch('info')));
  return infos.reduce((total, info) => ({ size: total.size + info.size, historyCount: total.historyCount + info.historyCount }), { size: 0, historyCount: 0 });
}
