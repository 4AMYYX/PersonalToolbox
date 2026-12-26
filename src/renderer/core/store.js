const DEFAULT_SETTINGS = {
  theme: 'system',
  lastTool: 'home',
  jos: {
    api: '',
    domain: '',
    remember: true,
    drafts: {}
  }
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function omitStoredJosAuthSettings(settings) {
  if (!isPlainObject(settings) || !isPlainObject(settings.jos)) return settings;
  const jos = { ...settings.jos };
  delete jos.parameterFontId;
  delete jos.identity;
  delete jos.timestampMode;
  delete jos.timestamp;
  delete jos.headers;
  if (isPlainObject(jos.drafts)) {
    jos.drafts = Object.fromEntries(Object.entries(jos.drafts).map(([key, draft]) => {
      if (!isPlainObject(draft)) return [key, draft];
      const safeDraft = { ...draft };
      delete safeDraft.queryRows;
      delete safeDraft.headers;
      return [key, safeDraft];
    }));
  }
  return { ...settings, jos };
}

function historyPathOnly(value) {
  const source = String(value ?? '');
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

function sanitizeHistory(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((entry) => ({ ...entry, url: historyPathOnly(entry?.url) }));
}

function sanitizeCredentials(credentials) {
  if (!isPlainObject(credentials)) return null;
  return {
    token: String(credentials.token ?? ''),
    appKey: String(credentials.appKey ?? ''),
    secret: String(credentials.secret ?? ''),
    remember: credentials.remember !== false
  };
}

function deepMerge(base, patch) {
  if (!isPlainObject(patch)) return patch === undefined ? base : patch;
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (isPlainObject(value) && isPlainObject(base[key])) {
      out[key] = deepMerge(base[key], value);
    } else if (Array.isArray(value)) {
      out[key] = value.slice();
    } else {
      out[key] = value;
    }
  }
  return out;
}

class AppStore {
  settings = structuredClone(DEFAULT_SETTINGS);
  credentials = null;
  credentialsStored = false;
  credentialHistory = [];
  encryptionAvailable = false;
  history = [];
  dataPath = '';
  appInfo = null;

  #listeners = new Set();
  #saveTimer = null;
  #dirty = false;
  #historySaveChain = Promise.resolve();

  async init() {
    const [state, appInfo] = await Promise.all([
      window.toolbox.state.load(),
      window.toolbox.app.info().catch(() => null)
    ]);

    const mergedSettings = deepMerge(structuredClone(DEFAULT_SETTINGS), state.settings || {});
    this.settings = omitStoredJosAuthSettings(mergedSettings);
    if (JSON.stringify(mergedSettings) !== JSON.stringify(this.settings)) {
      this.#dirty = true;
      this.scheduleSave();
    }
    this.credentials = sanitizeCredentials(state.credentials);
    if (state.credentials && JSON.stringify(state.credentials) !== JSON.stringify(this.credentials)) {
      void window.toolbox.state.saveCredentials(this.credentials).catch((error) => {
        console.error('[store] 清理本地凭据字段失败', error);
      });
    }
    this.credentialsStored = Boolean(state.credentialsStored);
    this.credentialHistory = Array.isArray(state.credentialHistory) ? state.credentialHistory : [];
    this.encryptionAvailable = Boolean(state.encryptionAvailable);
    this.history = sanitizeHistory(state.history);
    if (JSON.stringify(state.history || []) !== JSON.stringify(this.history)) {
      void window.toolbox.state.saveHistory(this.history).catch((error) => {
        console.error('[store] 清理历史 Query 参数失败', error);
      });
    }
    this.dataPath = state.dataPath || '';
    this.appInfo = appInfo;
    return this;
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  emit() {
    for (const listener of this.#listeners) {
      try {
        listener(this);
      } catch (error) {
        console.error('[store] listener failed', error);
      }
    }
  }

  get version() {
    return this.appInfo?.version || '1.0.0';
  }

  setSettings(patch) {
    this.settings = omitStoredJosAuthSettings(deepMerge(this.settings, patch));
    this.#dirty = true;
    this.emit();
    this.scheduleSave();
  }

  replaceSettings(next) {
    this.settings = omitStoredJosAuthSettings(deepMerge(structuredClone(DEFAULT_SETTINGS), next || {}));
    this.#dirty = true;
    this.emit();
    this.scheduleSave();
  }

  scheduleSave() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => this.flush(), 350);
  }

  async flush() {
    clearTimeout(this.#saveTimer);
    if (!this.#dirty) return;
    this.#dirty = false;
    try {
      this.settings = omitStoredJosAuthSettings(this.settings);
      await window.toolbox.state.saveSettings(this.settings);
    } catch (error) {
      this.#dirty = true;
      console.error('[store] 保存设置失败', error);
    }
  }

  async saveCredentials(credentials) {
    this.credentials = {
      token: String(credentials?.token ?? ''),
      appKey: String(credentials?.appKey ?? ''),
      secret: String(credentials?.secret ?? ''),
      remember: credentials?.remember !== false
    };
    this.credentialsStored = Boolean(
      this.credentials.remember &&
        (this.credentials.token || this.credentials.appKey || this.credentials.secret)
    );
    await window.toolbox.state.saveCredentials(this.credentials);
    this.emit();
  }

  async clearCredentials() {
    this.credentials = null;
    this.credentialsStored = false;
    await window.toolbox.state.clearCredentials();
    this.emit();
  }

  async saveCredentialHistory(credentials, authorizationFieldIds) {
    const result = await window.toolbox.state.saveCredentialHistory({
      token: String(credentials?.token ?? ''),
      appKey: String(credentials?.appKey ?? ''),
      secret: String(credentials?.secret ?? ''),
      ...(Array.isArray(authorizationFieldIds) ? { authorizationFieldIds: authorizationFieldIds.slice() } : {})
    });
    if (result?.status === 'saved' && result.record) {
      this.credentialHistory = [...this.credentialHistory, result.record];
      this.emit();
    }
    return result;
  }

  async deleteCredentialHistory(id) {
    const recordId = String(id ?? '').trim();
    if (!recordId) throw new Error('授权历史记录 ID 不能为空');
    const result = await window.toolbox.state.deleteCredentialHistory(recordId);
    if (result?.status === 'deleted' || result?.status === 'not-found') {
      this.credentialHistory = this.credentialHistory.filter((record) => String(record?.id ?? '') !== recordId);
      this.emit();
    }
    return result;
  }

  async addHistory(entry) {
    const record = {
      id: crypto.randomUUID(),
      at: Date.now(),
      ...structuredClone(entry),
      url: historyPathOnly(entry?.url)
    };
    this.history = [record, ...this.history].slice(0, 20);
    try {
      const operation = this.#historySaveChain.then(async () => {
        const submitted = this.history.slice();
        const persisted = await window.toolbox.state.saveHistory(submitted);
        if (Array.isArray(persisted)) {
          const submittedIds = new Set(submitted.map((item) => item.id));
          const concurrent = this.history.filter((item) => !submittedIds.has(item.id));
          const byId = new Map(this.history.map((item) => [item.id, item]));
          this.history = [...concurrent, ...persisted.map((item) => ({ ...byId.get(item.id), ...item }))].slice(0, 20);
        }
      });
      this.#historySaveChain = operation.catch(() => {});
      await operation;
    } catch (error) {
      record.persistenceError = error?.message || String(error);
      console.error('[store] 保存请求历史失败', error);
    }
    this.emit();
    return record;
  }

  async getHistorySnapshot(entry) {
    if (entry?.snapshot) return structuredClone(entry.snapshot);
    if (!entry?.snapshotAvailable && !entry?.snapshotRef) return null;
    return window.toolbox.state.getHistorySnapshot(entry.id);
  }

  async clearHistory() {
    await this.#historySaveChain;
    await window.toolbox.state.saveHistory([]);
    this.history = [];
    this.emit();
  }

  async clearAll() {
    await this.#historySaveChain;
    await window.toolbox.state.clearAll();
    this.settings = structuredClone(DEFAULT_SETTINGS);
    this.credentials = null;
    this.credentialsStored = false;
    this.credentialHistory = [];
    this.history = [];
    this.#dirty = false;
    this.emit();
  }
}

export const store = new AppStore();
