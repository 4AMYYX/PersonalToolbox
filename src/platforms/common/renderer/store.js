const stores = new Map();
export async function getPlatformStore(platformId, onError = (error) => console.error('[platform-store]', error)) {
  if (!stores.has(platformId)) stores.set(platformId, load(platformId, onError).catch((error) => { stores.delete(platformId); throw error; }));
  return stores.get(platformId);
}
async function load(platformId, onError) {
  const invoke = (action, input) => window.toolbox.platformState.action(platformId, action, input);
  const loaded = await invoke('load');
  let settings = loaded.settings;
  let pending = Promise.resolve();
  const queue = (action, input) => {
    const operation = pending.then(() => invoke(action, input));
    pending = operation.catch(() => {});
    return operation;
  };
  const store = {
    get settings() { return { jos: settings }; },
    history: loaded.history, credentialHistory: loaded.credentialHistory,
    setSettings(patch) {
      settings = { ...settings, ...patch.jos, drafts: patch.jos?.drafts ?? settings.drafts };
      // Keep explicit blank-body overrides, but discard absent transient fields.
      void queue('save-settings', structuredClone(settings)).catch(onError);
    },
    flush: () => pending,
    async saveCredentialHistory(values) {
      const result = await queue('save-credentials', values);
      if (result.status === 'saved') this.credentialHistory = [...this.credentialHistory, result.record];
      return result;
    },
    async deleteCredentialHistory(id) {
      const result = await queue('delete-credentials', id);
      this.credentialHistory = this.credentialHistory.filter((record) => record.id !== id);
      return result;
    },
    async addHistory(input) {
      const record = { id: crypto.randomUUID(), at: Date.now(), ...structuredClone(input) };
      this.history = [record, ...this.history].slice(0, 20);
      try {
        const saved = await queue('add-history', input);
        // Never replace newer in-flight request records with a stale list.
        this.history = this.history.map((item) => item.id === record.id ? { ...record, ...saved } : item);
        return { ...record, ...saved };
      } catch (error) { record.persistenceError = error.message; return record; }
    },
    async getHistorySnapshot(entry) { return entry.snapshot ? structuredClone(entry.snapshot) : invoke('get-history', entry.id); },
    async clearHistory() { await queue('clear-history'); this.history = []; }
  };
  return store;
}
