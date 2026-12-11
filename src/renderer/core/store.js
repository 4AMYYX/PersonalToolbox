const DEFAULT_SETTINGS = {
  theme: 'system',
  lastTool: 'home',
  jos: {
    api: 'postWaybill',
    domain: 'prod',
    identity: 'vender',
    remember: true,
    drafts: {}
  }
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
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

  async init() {
    const [state, appInfo] = await Promise.all([
      window.toolbox.state.load(),
      window.toolbox.app.info().catch(() => null)
    ]);

    this.settings = deepMerge(structuredClone(DEFAULT_SETTINGS), state.settings || {});
    this.credentials = state.credentials || null;
    this.credentialsStored = Boolean(state.credentialsStored);
    this.credentialHistory = Array.isArray(state.credentialHistory) ? state.credentialHistory : [];
    this.encryptionAvailable = Boolean(state.encryptionAvailable);
    this.history = Array.isArray(state.history) ? state.history : [];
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
    this.settings = deepMerge(this.settings, patch);
    this.#dirty = true;
    this.emit();
    this.scheduleSave();
  }

  replaceSettings(next) {
    this.settings = deepMerge(structuredClone(DEFAULT_SETTINGS), next || {});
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

  async saveCredentialHistory(credentials) {
    const result = await window.toolbox.state.saveCredentialHistory({
      token: String(credentials?.token ?? ''),
      appKey: String(credentials?.appKey ?? ''),
      secret: String(credentials?.secret ?? '')
    });
    if (result?.status === 'saved' && result.record) {
      this.credentialHistory = [...this.credentialHistory, result.record];
      this.emit();
    }
    return result;
  }

  async addHistory(entry) {
    const record = {
      id: crypto.randomUUID(),
      at: Date.now(),
      ...entry
    };
    this.history = [record, ...this.history].slice(0, 20);
    try {
      await window.toolbox.state.saveHistory(this.history);
    } catch (error) {
      console.error('[store] 保存请求历史失败', error);
    }
    this.emit();
    return record;
  }

  async clearHistory() {
    this.history = [];
    await window.toolbox.state.saveHistory([]);
    this.emit();
  }

  async clearAll() {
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
