import { store } from './store.js';

let mediaQuery = null;

export function resolveTheme(preference) {
  if (preference === 'light' || preference === 'dark') return preference;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(preference) {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  window.toolbox?.app?.setTheme(preference).catch(() => {});
  return resolved;
}

export function initTheme() {
  applyTheme(store.settings.theme);
  mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  mediaQuery.addEventListener('change', () => {
    if (store.settings.theme === 'system') applyTheme('system');
  });
  store.subscribe(() => {
    if (document.documentElement.dataset.theme !== resolveTheme(store.settings.theme)) {
      applyTheme(store.settings.theme);
    }
  });
}

export function setTheme(preference) {
  store.setSettings({ theme: preference });
  applyTheme(preference);
}

export function currentResolvedTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function toggleTheme() {
  setTheme(currentResolvedTheme() === 'dark' ? 'light' : 'dark');
  return currentResolvedTheme();
}
