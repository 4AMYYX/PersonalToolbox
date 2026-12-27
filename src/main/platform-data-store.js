import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { RequestHistoryStore, validSnapshotRef } from './request-history-store.js';

const MAX_FILE_BYTES = 256 * 1024 * 1024;
const MAX_SNAPSHOT_BYTES = 128 * 1024 * 1024;
const emptyState = () => ({ version: 1, settings: {}, credentials: [], history: [] });
const summary = ({ snapshot, ...record }) => ({ ...record, ...(snapshot || record.snapshotRef ? { snapshotAvailable: true } : {}) });

/** Dedicated encrypted file for one platform, with atomic serialized commits. */
export class EncryptedPlatformStore {
  constructor({ file, available, encrypt, decrypt, authorizationFieldIds = ['token', 'appKey', 'secret'] }) {
    Object.assign(this, { file, available, encrypt, decrypt });
    this.chain = Promise.resolve();
    this.state = null;
    if (!authorizationFieldIds.length || authorizationFieldIds.some((key) => !['token', 'appKey', 'secret'].includes(key))) throw new Error('授权字段配置无效');
    this.authorizationFieldIds = authorizationFieldIds.slice();
    this.snapshots = new RequestHistoryStore({
      directory: () => path.join(path.dirname(this.file()), path.basename(this.file(), '.bin') + '-history'),
      available: () => this.available(),
      encrypt: async (text) => Buffer.from(await this.encrypt(text)).toString('base64'),
      decrypt: (base64) => this.decrypt(Buffer.from(base64, 'base64'))
    });
  }

  async read() {
    if (this.state) return this.state;
    let bytes;
    try {
      if ((await fs.stat(this.file())).size > MAX_FILE_BYTES + 1024 * 1024) throw new Error('平台数据文件过大');
      bytes = await fs.readFile(this.file());
    } catch (error) { if (error.code === 'ENOENT') return (this.state = emptyState()); throw error; }
    if (!await this.available()) throw new Error('系统加密不可用，无法读取平台数据；原文件未改动');
    const data = JSON.parse(await this.decrypt(bytes));
    if (data.version !== 1 || !Array.isArray(data.history) || !Array.isArray(data.credentials)) throw new Error('平台数据格式无效');
    return (this.state = data);
  }

  async persist(next) {
    if (!await this.available()) throw new Error('系统加密不可用，平台数据未保存；不会回退为明文');
    const json = JSON.stringify(next);
    if (Buffer.byteLength(json, 'utf8') > MAX_FILE_BYTES) throw new Error('平台数据超过 256 MB，未保存');
    const bytes = await this.encrypt(json);
    const file = this.file();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${crypto.randomUUID()}.tmp`;
    try { await fs.writeFile(temp, bytes); await fs.rename(temp, file); }
    catch (error) { await fs.rm(temp, { force: true }).catch(() => {}); throw error; }
    this.state = next;
  }

  dispatch(action, input) {
    const operation = this.chain.then(() => this.perform(action, input));
    this.chain = operation.catch(() => {});
    return operation;
  }

  async perform(action, input) {
    // Clearing must also work when the original file cannot be decrypted.
    if (action === 'clear') {
      const directory = this.snapshots.directory();
      for (const name of await fs.readdir(directory).catch((error) => { if (error.code === 'ENOENT') return []; throw error; })) {
        const ref = name.replace(/\.bin(?:\.tmp)?$/, '');
        if (validSnapshotRef(ref)) await fs.rm(path.join(directory, name), { force: true });
      }
      await fs.rm(this.file(), { force: true });
      this.state = emptyState();
      return true;
    }
    const state = await this.read();
    if (action === 'load') return structuredClone({ settings: state.settings, credentialHistory: state.credentials, history: state.history.map(summary) });
    if (action === 'get-history') {
      const entry = state.history.find((item) => item.id === String(input));
      return entry?.snapshotRef ? this.snapshots.read(entry.snapshotRef) : structuredClone(entry?.snapshot || null);
    }
    if (action === 'info') {
      let size = await fs.stat(this.file()).then((stat) => stat.size).catch(() => 0);
      for (const item of state.history) if (item.snapshotRef) size += await this.snapshots.size(item.snapshotRef).catch(() => 0);
      return { size, historyCount: state.history.length };
    }
    let next = { ...state };
    let result = true;
    let createdSnapshot = null;
    if (action === 'save-settings') {
      const source = input && typeof input === 'object' ? input : {};
      // No headers, query rows, credentials, or arbitrary settings are persisted as drafts.
      next.settings = {
        api: String(source.api ?? ''), apiSelected: Boolean(source.apiSelected),
        domain: String(source.domain ?? ''), domainSelected: Boolean(source.domainSelected),
        drafts: Object.fromEntries(Object.entries(source.drafts || {}).map(([id, draft]) => [id, {
          overrides: Object.fromEntries(Object.entries(draft?.overrides || {}).filter(([key]) => ['method', 'suffix', 'body'].includes(key)))
        }]))
      };
      if (Buffer.byteLength(JSON.stringify(next.settings), 'utf8') > 4 * 1024 * 1024) throw new Error('平台设置超过 4 MB');
    } else if (action === 'save-credentials') {
      const values = Object.fromEntries(this.authorizationFieldIds.map((key) => [key, String(input?.[key] ?? '').trim()]));
      if (Object.values(values).some((value) => !value)) throw new Error('请填写当前平台所需的全部授权字段');
      if (state.credentials.some((record) => Object.keys(values).every((key) => record[key] === values[key]))) return { status: 'duplicate' };
      if (state.credentials.length >= 100) throw new Error('授权历史已达到 100 条上限，请先删除不需要的记录');
      const record = { id: crypto.randomUUID(), at: Date.now(), ...values };
      next.credentials = [...state.credentials, record];
      result = { status: 'saved', record };
    } else if (action === 'delete-credentials') {
      next.credentials = state.credentials.filter((record) => record.id !== String(input));
      result = { status: next.credentials.length === state.credentials.length ? 'not-found' : 'deleted' };
    } else if (action === 'add-history') {
      if (input?.snapshot?.version !== 1) throw new Error('请求历史快照格式无效');
      if (Buffer.byteLength(JSON.stringify(input.snapshot), 'utf8') > MAX_SNAPSHOT_BYTES) throw new Error('完整历史超过 128 MB，本次仅保留在内存');
      const url = new URL(input.url);
      url.search = ''; url.hash = '';
      createdSnapshot = await this.snapshots.write(input.snapshot);
      const record = {
        id: crypto.randomUUID(), at: Date.now(), apiId: String(input.apiId ?? ''), apiName: String(input.apiName ?? ''),
        method: String(input.method ?? 'POST'), url: url.toString(), status: Number(input.status) || 0,
        ok: Boolean(input.ok), ms: Number(input.ms) || 0, size: Number(input.size) || 0,
        error: String(input.error ?? '').slice(0, 500), snapshotRef: createdSnapshot
      };
      next.history = [record, ...state.history].slice(0, 20);
      let total = 0;
      next.history = await (async () => {
        const retained = [];
        for (const item of next.history) {
          const size = item.snapshotRef ? await this.snapshots.size(item.snapshotRef).catch(() => 0) : Buffer.byteLength(JSON.stringify(item), 'utf8');
          if (total + size <= MAX_FILE_BYTES) { retained.push(item); total += size; }
        }
        return retained;
      })();
      result = summary(record);
    } else if (action === 'clear-history') next.history = [];
    else throw new Error('不支持的平台数据操作');
    try { await this.persist(next); }
    catch (error) { if (createdSnapshot) await this.snapshots.remove(createdSnapshot).catch(() => {}); throw error; }
    const kept = new Set(next.history.map((entry) => entry.snapshotRef));
    for (const entry of state.history) {
      if (validSnapshotRef(entry.snapshotRef) && !kept.has(entry.snapshotRef)) await this.snapshots.remove(entry.snapshotRef).catch(() => {});
    }
    return structuredClone(result);
  }
}
