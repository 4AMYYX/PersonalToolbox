import { app, ipcMain, safeStorage } from 'electron';
import path from 'node:path';
import { EnvironmentStore } from './store.js';
import { resolveVariable } from '../../shared/environment.js';

async function available() {
  return typeof safeStorage.isAsyncEncryptionAvailable === 'function'
    ? safeStorage.isAsyncEncryptionAvailable() : safeStorage.isEncryptionAvailable();
}
async function encrypt(text) {
  return Buffer.from(typeof safeStorage.encryptStringAsync === 'function'
    ? await safeStorage.encryptStringAsync(text) : safeStorage.encryptString(text)).toString('base64');
}
async function decrypt(text) {
  const bytes = Buffer.from(text, 'base64');
  if (typeof safeStorage.decryptStringAsync !== 'function') return safeStorage.decryptString(bytes);
  const value = await safeStorage.decryptStringAsync(bytes);
  if (typeof value === 'string') return value;
  if (typeof value?.result !== 'string') throw new Error('系统安全存储解密失败');
  return value.result;
}
const store = new EnvironmentStore({
  file: () => path.join(app.getPath('userData'), 'environments.json'), available, encrypt, decrypt
});
export async function environmentResolver() {
  const values = await store.values();
  const secrets = new Set();
  const lookup = name => {
    const item = values.get(name);
    if (item?.secret && item.value) secrets.add(item.value);
    return item;
  };
  return { secrets, resolve: (value, options) => resolveVariable(value, lookup, options) };
}
export function resolveCryptoPayload(payload, resolve) {
  return { ...payload, input: resolve(payload.input), steps: payload.steps.map(step => ({
    ...step, parameters: Object.fromEntries(Object.entries(step.parameters || {}).map(([k, v]) => [k, resolve(v)]))
  })) };
}
export function resolveHttpPayload(payload, resolve) {
  const out = { ...payload };
  for (const key of ['url', 'urlBase']) if (typeof out[key] === 'string') out[key] = resolve(out[key], { interpolate: true });
  if (typeof out.body === 'string') out.body = resolve(out.body);
  for (const key of ['queryRows', 'headerRows']) if (Array.isArray(out[key])) {
    out[key] = out[key].map(row => row.enabled === false ? { ...row } : ({ ...row, value: resolve(row.value) }));
  }
  if (out.headers && typeof out.headers === 'object') {
    out.headers = Object.fromEntries(Object.entries(out.headers).map(([k, v]) => [k, resolve(v)]));
  }
  return out;
}
export function redactEnvironment(value, secrets) {
  const variants = [...secrets].filter(Boolean).flatMap(s => [s, encodeURIComponent(s), new URLSearchParams({ v: s }).toString().slice(2)])
    .sort((a, b) => b.length - a.length);
  const redact = item => {
    if (typeof item === 'string') {
      for (const secret of variants) item = item.split(secret).join('***');
      return item;
    }
    if (Array.isArray(item)) return item.map(redact);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, redact(v)]));
    return item;
  };
  return redact(value);
}
export function registerEnvironmentIpc() {
  ipcMain.handle('environment:action', (_event, action, input) => {
    if (!['list','select','save-env','delete-env','save-var','delete-var','reveal'].includes(action)) throw new Error('未知环境操作');
    return store.dispatch(action, input);
  });
  ipcMain.handle('environment:resolve-public', async (_event, value) => {
    const values = await store.values();
    return resolveVariable(value, name => {
      const item = values.get(name);
      if (item?.secret) throw new Error('敏感变量仅可用于密钥或请求参数');
      return item;
    });
  });
}
export const clearEnvironment = () => store.dispatch('clear');
