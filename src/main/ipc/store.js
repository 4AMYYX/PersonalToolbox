import { app, ipcMain, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { logError, log } from '../logger.js';

const STORE_VERSION = 1;
const MAX_SETTINGS_BYTES = 4 * 1024 * 1024;
const MAX_HISTORY_ITEMS = 20;
const MAX_HISTORY_BODY_CHARS = 256 * 1024;

const DEFAULTS = () => ({
  version: STORE_VERSION,
  settings: {},
  credentials: null,
  history: [],
  meta: { createdAt: Date.now() }
});

let cache = null;
let writeChain = Promise.resolve();

export function getStorePath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function plainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function cloneJson(value, label) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    throw new Error(label + '包含无法序列化的内容');
  }
}

function sanitizeSettings(settings) {
  const clean = cloneJson(plainObject(settings), '设置');
  const size = Buffer.byteLength(JSON.stringify(clean), 'utf8');
  if (size > MAX_SETTINGS_BYTES) throw new Error('设置数据超过 4 MB，已拒绝保存');
  return clean;
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(0, MAX_HISTORY_ITEMS).map((item) => {
    const entry = plainObject(item);
    return {
      id: String(entry.id || crypto.randomUUID()).slice(0, 80),
      at: Number(entry.at) || Date.now(),
      apiId: String(entry.apiId || '').slice(0, 80),
      apiName: String(entry.apiName || '').slice(0, 120),
      method: String(entry.method || 'POST').slice(0, 12),
      url: String(entry.url || '').slice(0, 3000),
      status: Number(entry.status) || 0,
      ok: Boolean(entry.ok),
      ms: Number(entry.ms) || 0,
      size: Number(entry.size) || 0,
      body: String(entry.body || '').slice(0, MAX_HISTORY_BODY_CHARS),
      error: String(entry.error || '').slice(0, 500)
    };
  });
}

function loadStore() {
  if (cache) return cache;
  cache = DEFAULTS();
  try {
    const parsed = JSON.parse(fs.readFileSync(getStorePath(), 'utf8'));
    if (parsed && typeof parsed === 'object') {
      cache.settings = plainObject(parsed.settings);
      cache.credentials = parsed.credentials && typeof parsed.credentials === 'object' ? parsed.credentials : null;
      cache.history = sanitizeHistory(parsed.history);
      cache.meta = plainObject(parsed.meta);
    }
  } catch (error) {
    if (error && error.code !== 'ENOENT') logError('读取配置失败', error);
  }
  return cache;
}

async function persist() {
  const json = JSON.stringify(loadStore(), null, 2);
  const file = getStorePath();
  writeChain = writeChain
    .then(async () => {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmp, json, 'utf8');
      await fs.promises.rename(tmp, file);
    })
    .catch((error) => logError('保存配置失败', error));
  return writeChain;
}

async function encryptionAvailable() {
  if (typeof safeStorage.isAsyncEncryptionAvailable === 'function') {
    return Boolean(await safeStorage.isAsyncEncryptionAvailable());
  }
  return Boolean(safeStorage.isEncryptionAvailable());
}

async function encryptText(plain) {
  if (typeof safeStorage.encryptStringAsync === 'function') {
    return Buffer.from(await safeStorage.encryptStringAsync(plain)).toString('base64');
  }
  return safeStorage.encryptString(plain).toString('base64');
}

async function decryptText(encryptedBase64) {
  const buffer = Buffer.from(encryptedBase64, 'base64');
  if (typeof safeStorage.decryptStringAsync === 'function') {
    return await safeStorage.decryptStringAsync(buffer);
  }
  return safeStorage.decryptString(buffer);
}

async function packCredentials(input) {
  if (!input || typeof input !== 'object') return null;
  if (input.remember === false) return null;

  const token = String(input.token ?? '');
  const appKey = String(input.appKey ?? '');
  const secret = String(input.secret ?? '');
  if (!token && !appKey && !secret) return null;

  const payload = JSON.stringify({ token, appKey, secret });

  if (await encryptionAvailable()) {
    try {
      return {
        v: 1,
        enc: 'safeStorage',
        data: await encryptText(payload)
      };
    } catch (error) {
      logError('加密凭据失败，回退为明文存储', error);
    }
  }

  return { v: 1, enc: 'plain', data: payload };
}

async function unpackCredentials(stored) {
  if (!stored || typeof stored !== 'object') return null;
  try {
    let payload = null;
    if (stored.enc === 'safeStorage') {
      payload = await decryptText(String(stored.data || ''));
    } else if (stored.enc === 'plain') {
      payload = String(stored.data || '');
    }
    if (!payload) return null;
    const parsed = JSON.parse(payload);
    return {
      token: String(parsed.token || ''),
      appKey: String(parsed.appKey || ''),
      secret: String(parsed.secret || ''),
      remember: true,
      encrypted: stored.enc === 'safeStorage'
    };
  } catch (error) {
    logError('解密凭据失败', error);
    return null;
  }
}

async function dataInfo() {
  const file = getStorePath();
  let size = 0;
  try {
    size = fs.statSync(file).size;
  } catch {
    /* 尚未创建 */
  }
  const store = loadStore();
  return {
    path: file,
    size,
    encryptionAvailable: await encryptionAvailable(),
    credentialsStored: Boolean(store.credentials),
    historyCount: store.history.length
  };
}

export function registerStoreIpc() {
  ipcMain.handle('state:load', async () => {
    const store = loadStore();
    return {
      settings: store.settings,
      credentials: await unpackCredentials(store.credentials),
      credentialsStored: Boolean(store.credentials),
      history: store.history,
      dataPath: getStorePath(),
      encryptionAvailable: await encryptionAvailable()
    };
  });

  ipcMain.handle('settings:save', async (_event, settings) => {
    loadStore().settings = sanitizeSettings(settings);
    await persist();
    return true;
  });

  ipcMain.handle('credentials:save', async (_event, credentials) => {
    loadStore().credentials = await packCredentials(credentials);
    await persist();
    return true;
  });

  ipcMain.handle('credentials:clear', async () => {
    loadStore().credentials = null;
    await persist();
    return true;
  });

  ipcMain.handle('history:save', async (_event, history) => {
    loadStore().history = sanitizeHistory(history);
    await persist();
    return true;
  });

  ipcMain.handle('data:clear', async () => {
    cache = DEFAULTS();
    await persist();
    log('本机数据已清除');
    return true;
  });

  ipcMain.handle('data:info', () => dataInfo());
}
