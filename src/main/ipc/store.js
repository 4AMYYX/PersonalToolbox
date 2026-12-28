import { app, ipcMain, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { logError, log } from '../logger.js';
import { ADDRESS_CONFIG_MIGRATION_VERSION, planAddressConfigMigration } from '../../platforms/jd-sp-api/migration.js';
import { upgradeJdCatalog } from '../../platforms/jd-sp-api/catalog-upgrade.js';
import { RequestHistoryStore, validSnapshotRef, MAX_HISTORY_DISK_BYTES } from '../request-history-store.js';
import { clearPlatformData, platformDataInfo } from './platform-data.js';
import { clearEnvironment } from '../environment/service.js';

const STORE_VERSION = 1;
const MAX_SETTINGS_BYTES = 4 * 1024 * 1024;
const MAX_HISTORY_ITEMS = 20;
const MAX_HISTORY_BODY_CHARS = 256 * 1024;
export const MAX_CREDENTIAL_HISTORY_ITEMS = 100;
const DEFAULT_AUTHORIZATION_FIELD_IDS = Object.freeze(['appKey', 'token', 'secret']);

const DEFAULTS = () => ({
  version: STORE_VERSION,
  settings: {},
  credentials: null,
  credentialHistory: [],
  history: [],
  meta: { createdAt: Date.now() }
});

let cache = null;
let writeChain = Promise.resolve();
let credentialHistorySaveChain = Promise.resolve();
let historyQueryMigrationNeeded = false;

function credentialHistoryError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export function normalizeCredentialHistoryEntry(input) {
  const source = input && typeof input === 'object' ? input : {};
  const entry = {
    token: String(source.token ?? '').trim(),
    appKey: String(source.appKey ?? '').trim(),
    secret: String(source.secret ?? '').trim()
  };
  if (!entry.token || !entry.appKey || !entry.secret) {
    throw credentialHistoryError('App-Key、Access-Token 和 App-Secret 均为必填项', 'INVALID_CREDENTIALS');
  }
  return entry;
}

export function normalizeCredentialHistoryFieldIds(fieldIds = DEFAULT_AUTHORIZATION_FIELD_IDS) {
  if (!Array.isArray(fieldIds)) {
    throw credentialHistoryError('授权字段配置必须是数组', 'INVALID_AUTHORIZATION_FIELDS');
  }
  const allowed = new Set(DEFAULT_AUTHORIZATION_FIELD_IDS);
  if (
    fieldIds.length !== DEFAULT_AUTHORIZATION_FIELD_IDS.length
      || new Set(fieldIds).size !== fieldIds.length
      || fieldIds.some((fieldId) => !allowed.has(fieldId))
  ) {
    throw credentialHistoryError('授权字段配置必须且只能包含 appKey、token、secret', 'INVALID_AUTHORIZATION_FIELDS');
  }
  return fieldIds.slice();
}

export function planCredentialHistorySave(existing, input, configuredFieldIds = DEFAULT_AUTHORIZATION_FIELD_IDS) {
  const records = Array.isArray(existing) ? existing : [];
  const candidate = normalizeCredentialHistoryEntry(input);
  const fieldIds = normalizeCredentialHistoryFieldIds(configuredFieldIds);
  const duplicate = records.some((record) => fieldIds.every((fieldId) =>
    String(record?.[fieldId] ?? '').trim() === candidate[fieldId]
  ));

  if (duplicate) return { status: 'duplicate', records };
  if (records.length >= MAX_CREDENTIAL_HISTORY_ITEMS) {
    throw credentialHistoryError(
      `授权历史已达到 ${MAX_CREDENTIAL_HISTORY_ITEMS} 条上限；未保存，也未删除旧记录`,
      'CREDENTIAL_HISTORY_LIMIT'
    );
  }
  return { status: 'saved', records, candidate };
}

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

function stripHistoryQuery(urlText) {
  const source = String(urlText || '');
  if (!source) return '';
  try {
    const url = new URL(source);
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return source.split(/[?#]/, 1)[0];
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
    const rawUrl = String(entry.url || '').slice(0, 3000);
    const url = stripHistoryQuery(rawUrl);
    if (url !== rawUrl) historyQueryMigrationNeeded = true;
    return {
      id: String(entry.id || crypto.randomUUID()).slice(0, 80),
      at: Number(entry.at) || Date.now(),
      apiId: String(entry.apiId || '').slice(0, 80),
      apiName: String(entry.apiName || '').slice(0, 120),
      method: String(entry.method || 'POST').slice(0, 12),
      url,
      status: Number(entry.status) || 0,
      ok: Boolean(entry.ok),
      ms: Number(entry.ms) || 0,
      size: Number(entry.size) || 0,
      body: String(entry.body || '').slice(0, MAX_HISTORY_BODY_CHARS),
      error: String(entry.error || '').slice(0, 500),
      ...(validSnapshotRef(entry.snapshotRef) ? { snapshotRef: entry.snapshotRef, snapshotAvailable: true } : {})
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
      cache.credentialHistory = Array.isArray(parsed.credentialHistory) ? parsed.credentialHistory : [];
      cache.history = sanitizeHistory(parsed.history);
      cache.meta = plainObject(parsed.meta);
    }
  } catch (error) {
    if (error && error.code !== 'ENOENT') logError('读取配置失败', error);
  }
  return cache;
}

function queuePersist(snapshot, onSuccess) {
  const file = getStorePath();
  const operation = writeChain.then(async () => {
    const value = typeof snapshot === 'function' ? snapshot() : snapshot;
    const json = JSON.stringify(value, null, 2);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, json, 'utf8');
    await fs.promises.rename(tmp, file);
    onSuccess?.();
  });
  writeChain = operation.catch((error) => logError('保存配置失败', error));
  return operation;
}

async function persist() {
  await queuePersist(loadStore);
  historyQueryMigrationNeeded = false;
}

function serializeCredentialHistorySave(task) {
  const operation = credentialHistorySaveChain.then(task);
  credentialHistorySaveChain = operation.catch(() => {});
  return operation;
}

async function migrateLegacyJosAddressData() {
  return serializeCredentialHistorySave(async () => {
    const current = loadStore();
    const plan = planAddressConfigMigration(current, ADDRESS_CONFIG_MIGRATION_VERSION);
    if (!plan.required) return false;
    const next = plan.next;
    await queuePersist(
      () => next,
      () => {
        cache = next;
        historyQueryMigrationNeeded = false;
      }
    );
    return true;
  });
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
    // Electron 45+ resolves to { result, shouldReEncrypt }; older releases
    // and compatible wrappers may still resolve directly to a string.
    let decrypted = await safeStorage.decryptStringAsync(buffer);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (typeof decrypted === 'string') return decrypted;
      if (!decrypted || typeof decrypted.result !== 'string') {
        throw new Error('系统加密接口返回了无效的解密结果');
      }
      if (!decrypted.shouldReEncrypt) return decrypted.result;
      decrypted = await safeStorage.decryptStringAsync(buffer);
    }
    throw new Error('系统加密密钥轮换未能完成');
  }
  return safeStorage.decryptString(buffer);
}

const requestHistoryStore = new RequestHistoryStore({
  directory: () => path.join(app.getPath('userData'), 'request-history'),
  available: encryptionAvailable,
  encrypt: encryptText,
  decrypt: decryptText
});

async function saveRequestHistory(history) {
  const previous = loadStore().history;
  const incoming = Array.isArray(history) ? history.slice(0, MAX_HISTORY_ITEMS) : [];
  const created = [];
  const records = [];
  let diskBytes = 0;
  try {
    for (const entry of incoming) {
      const record = sanitizeHistory([entry])[0];
      // Only trust refs already associated with this record by main.
      delete record.snapshotRef;
      delete record.snapshotAvailable;
      const old = previous.find((item) => item.id === record.id);
      if (old?.snapshotRef) record.snapshotRef = old.snapshotRef;
      else if (entry?.snapshot) {
        record.snapshotRef = await requestHistoryStore.write(entry.snapshot);
        created.push(record.snapshotRef);
      }
      if (record.snapshotRef) {
        let size = 0;
        try { size = await requestHistoryStore.size(record.snapshotRef); } catch { /* Keep unavailable history visible. */ }
        if (diskBytes + size > MAX_HISTORY_DISK_BYTES) continue;
        diskBytes += size;
        record.snapshotAvailable = true;
        record.body = ''; // Request body and credentials belong only in the encrypted snapshot.
      }
      records.push(record);
    }
    await queuePersist(() => ({ ...loadStore(), history: records }), () => { loadStore().history = records; });
  } catch (error) {
    for (const ref of created) await requestHistoryStore.remove(ref).catch(() => {});
    throw error;
  }
  const retained = new Set(records.map((entry) => entry.snapshotRef).filter(Boolean));
  for (const ref of new Set([...previous.map((entry) => entry.snapshotRef), ...created])) {
    if (validSnapshotRef(ref) && !retained.has(ref)) {
      await requestHistoryStore.remove(ref).catch((error) => logError('删除过期请求快照失败', error));
    }
  }
  return records;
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

async function packCredentialHistoryEntry(input) {
  let available = false;
  try {
    available = await encryptionAvailable();
  } catch (error) {
    throw credentialHistoryError(`系统加密状态检查失败，授权历史未保存：${error.message}`, 'ENCRYPTION_UNAVAILABLE');
  }
  if (!available) {
    throw credentialHistoryError('系统加密不可用，已拒绝保存授权历史', 'ENCRYPTION_UNAVAILABLE');
  }

  const payload = JSON.stringify({
    token: input.token,
    appKey: input.appKey,
    secret: input.secret
  });
  try {
    return {
      id: crypto.randomUUID(),
      at: Date.now(),
      v: 1,
      enc: 'safeStorage',
      data: await encryptText(payload)
    };
  } catch (error) {
    throw credentialHistoryError(`授权历史加密失败，未保存：${error.message}`, 'ENCRYPTION_FAILED');
  }
}

async function unpackCredentialHistory(records) {
  if (!Array.isArray(records)) return [];
  const result = [];
  for (const record of records) {
    if (!record || record.enc !== 'safeStorage' || typeof record.data !== 'string') {
      throw credentialHistoryError('授权历史存储格式无效；为保护凭证，已拒绝读取', 'INVALID_CREDENTIAL_HISTORY');
    }
    try {
      const payload = await decryptText(record.data);
      const credentials = normalizeCredentialHistoryEntry(JSON.parse(payload));
      result.push({
        id: String(record.id || ''),
        at: Number(record.at) || 0,
        ...credentials
      });
    } catch (error) {
      if (error?.code === 'INVALID_CREDENTIALS') {
        throw credentialHistoryError('授权历史内容无效；为保护凭证，已拒绝读取', 'INVALID_CREDENTIAL_HISTORY');
      }
      throw credentialHistoryError(`授权历史解密失败：${error.message}`, 'CREDENTIAL_HISTORY_DECRYPT_FAILED');
    }
  }
  return result;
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
  const platformInfo = await platformDataInfo();
  size += platformInfo.size;
  for (const entry of store.history) {
    if (entry.snapshotRef) size += await requestHistoryStore.size(entry.snapshotRef).catch(() => 0);
  }
  return {
    path: file,
    size,
    encryptionAvailable: await encryptionAvailable(),
    credentialsStored: Boolean(store.credentials),
    historyCount: store.history.length + platformInfo.historyCount
  };
}

export function registerStoreIpc() {
  ipcMain.handle('state:load', async () => {
    let store = loadStore();
    await migrateLegacyJosAddressData();
    store = loadStore();
    const upgradedSettings = upgradeJdCatalog(store.settings);
    if (upgradedSettings !== store.settings) {
      await queuePersist(() => ({ ...loadStore(), settings: upgradedSettings }), () => { store.settings = upgradedSettings; });
    }
    if (historyQueryMigrationNeeded) {
      await persist();
      historyQueryMigrationNeeded = false;
    }
    return {
      settings: store.settings,
      credentials: await unpackCredentials(store.credentials),
      credentialHistory: await unpackCredentialHistory(store.credentialHistory),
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

  ipcMain.handle('credential-history:save', async (_event, credentials) => {
    return serializeCredentialHistorySave(async () => {
      const candidate = normalizeCredentialHistoryEntry(credentials);
      const authorizationFieldIds = normalizeCredentialHistoryFieldIds(credentials?.authorizationFieldIds);
      const store = loadStore();
      const existing = await unpackCredentialHistory(store.credentialHistory);
      const plan = planCredentialHistorySave(existing, candidate, authorizationFieldIds);
      if (plan.status === 'duplicate') {
        return { status: 'duplicate', duplicate: true, message: '相同授权参数组合已存在，旧记录未覆盖' };
      }

      const packed = await packCredentialHistoryEntry(plan.candidate);
      const record = { id: packed.id, at: packed.at, ...plan.candidate };
      const previous = store.credentialHistory;
      const next = [...previous, packed];
      try {
        await queuePersist(
          () => ({ ...loadStore(), credentialHistory: next }),
          () => { store.credentialHistory = next; }
        );
      } catch (error) {
        throw credentialHistoryError(`授权历史写入失败，未确认保存：${error.message}`, 'CREDENTIAL_HISTORY_WRITE_FAILED');
      }
      return { status: 'saved', duplicate: false, record };
    });
  });

  ipcMain.handle('credential-history:delete', async (_event, recordId) => {
    return serializeCredentialHistorySave(async () => {
      const id = String(recordId ?? '').trim().slice(0, 80);
      if (!id) {
        throw credentialHistoryError('授权历史记录 ID 不能为空', 'INVALID_CREDENTIAL_HISTORY_ID');
      }

      const store = loadStore();
      const previous = Array.isArray(store.credentialHistory) ? store.credentialHistory : [];
      const next = previous.filter((record) => String(record?.id ?? '') !== id);
      if (next.length === previous.length) return { status: 'not-found' };

      try {
        await queuePersist(
          () => ({ ...loadStore(), credentialHistory: next }),
          () => { store.credentialHistory = next; }
        );
      } catch (error) {
        throw credentialHistoryError(`授权历史删除失败：${error.message}`, 'CREDENTIAL_HISTORY_WRITE_FAILED');
      }
      return { status: 'deleted' };
    });
  });

  ipcMain.handle('history:save', async (_event, history) => {
    return serializeCredentialHistorySave(() => saveRequestHistory(history));
  });

  ipcMain.handle('history:get', async (_event, recordId) => {
    const record = loadStore().history.find((entry) => entry.id === String(recordId));
    if (!record) throw new Error('请求历史记录不存在');
    if (!record.snapshotRef) return null;
    return requestHistoryStore.read(record.snapshotRef);
  });

  ipcMain.handle('data:clear', async () => {
    await serializeCredentialHistorySave(async () => {
      await clearPlatformData();
      await clearEnvironment();
      await saveRequestHistory([]);
      cache = DEFAULTS();
      await persist();
    });
    log('本机数据已清除');
    return true;
  });

  ipcMain.handle('data:info', () => dataInfo());
}
