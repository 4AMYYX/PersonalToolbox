const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

const api = {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  app: {
    info: () => invoke('app:info'),
    restart: () => invoke('app:restart'),
    openDataDir: () => invoke('app:open-data-dir'),
    openLogDir: () => invoke('app:open-log-dir'),
    setTheme: (source) => invoke('app:set-theme', source)
  },
  archiveUpdate: {
    action: (action, input) => invoke('archive-update:action', action, input),
    onProgress: (callback) => {
      const listener = (_event, message) => callback(message);
      ipcRenderer.on('archive-update:progress', listener);
      return () => ipcRenderer.removeListener('archive-update:progress', listener);
    }
  },
  state: {
    load: () => invoke('state:load'),
    saveSettings: (settings) => invoke('settings:save', settings),
    saveCredentials: (credentials) => invoke('credentials:save', credentials),
    clearCredentials: () => invoke('credentials:clear'),
    saveCredentialHistory: (credentials) => invoke('credential-history:save', credentials),
    deleteCredentialHistory: (recordId) => invoke('credential-history:delete', recordId),
    saveHistory: (history) => invoke('history:save', history),
    getHistorySnapshot: (id) => invoke('history:get', id),
    clearAll: () => invoke('data:clear'),
    dataInfo: () => invoke('data:info')
  },
  platformState: {
    action: (platformId, action, input) => invoke('platform-state:action', platformId, action, input)
  },
  http: {
    request: (payload) => invoke('http:request', payload)
  },
  crypto: {
    run: (action, payload) => invoke('crypto:run', action, payload)
  },
  environment: {
    action: (action, input) => invoke('environment:action', action, input),
    resolvePublic: (value) => invoke('environment:resolve-public', value)
  },
  file: {
    saveText: (options) => invoke('file:save-text', options),
    pathForFile: (file) => webUtils.getPathForFile(file)
  },
  tabular: {
    open: (kind, path) => invoke('tabular:open', kind, path),
    release: (token) => invoke('tabular:release', token),
    saveRes: (token, changes, mode) => invoke('tabular:save-res', token, changes, mode)
  },
  clipboard: {
    write: (text) => invoke('clipboard:write', text),
    read: () => invoke('clipboard:read')
  },
  shell: {
    openExternal: (url) => invoke('shell:open-external', url)
  },
  nav: {
    onDirectoryToggle: (callback) => {
      const listener = (_event, id) => callback(id);
      ipcRenderer.on('nav:toggle-directory', listener);
      return () => ipcRenderer.removeListener('nav:toggle-directory', listener);
    },
    onGo: (callback) => {
      const listener = (_event, id) => callback(id);
      ipcRenderer.on('nav:goto', listener);
      return () => ipcRenderer.removeListener('nav:goto', listener);
    }
  },
  smoke: {
    updateFixtures: (input) => invoke('smoke:update-fixtures', input),
    updateVerify: (input) => invoke('smoke:update-verify', input),
    tabularPrepare: () => invoke('smoke:tabular-prepare'),
    tabularVerify: (overwrite = false) => invoke('smoke:tabular-verify', overwrite),
    navigationMenu: (id) => invoke('smoke:navigation-menu', id),
    glassPreferences: () => invoke('smoke:glass-preferences'),
    glassSamples: () => invoke('smoke:glass-samples'),
    requestTabFocusStyle: () => invoke('smoke:request-tab-focus-style'),
    viewport: (size) => invoke('smoke:viewport', size),
    record: (results) => invoke('smoke:record', results),
    httpFixture: (fixture) => invoke('smoke:http-fixture', fixture),
    capture: (name) => invoke('smoke:capture', name),
    textInput: (input) => invoke('smoke:text-input', input),
    done: (result) => invoke('smoke:done', result)
  }
};

contextBridge.exposeInMainWorld('toolbox', api);
