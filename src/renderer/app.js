import './tools/index.js';
import { store } from './core/store.js';
import { initTheme, toggleTheme } from './core/theme.js';
import { createRouter } from './core/router.js';
import { createSidebar } from './components/sidebar.js';
import { createTopbar } from './components/topbar.js';
import { createPalette } from './components/palette.js';
import { getToolGroups } from './core/registry.js';
import { h } from './core/dom.js';
import { logoMark } from './core/icons.js';
import { initInputContextActions } from './core/input-context.js';

const rendererErrors = [];

window.addEventListener('error', (event) => {
  const message = event.message || String(event.error || 'unknown error');
  rendererErrors.push(message);
  console.error('[renderer]', event.error || message);
});

window.addEventListener('unhandledrejection', (event) => {
  rendererErrors.push(String(event.reason));
  console.error('[renderer] unhandled rejection', event.reason);
});

function renderFatal(error) {
  document.body.classList.add('is-ready');
  document.getElementById('boot')?.remove();
  const app = document.getElementById('app');
  app.replaceChildren(
    h(
      'div',
      { class: 'fatal-screen' },
      logoMark(56),
      h('h1', { text: '启动失败' }),
      h('p', { text: '客户端初始化时遇到问题，请把下面的信息反馈给开发者。' }),
      h('pre', { class: 'fatal-screen__detail', text: String(error?.stack || error) }),
      h('button', {
        class: 'btn btn--primary',
        type: 'button',
        onclick: () => location.reload(),
        text: '重新加载'
      })
    )
  );
}

async function boot() {
  await store.init();
  initTheme();
  initInputContextActions();

  let router = null;
  let palette = null;
  let topbar = null;

  const sidebar = createSidebar({
    container: document.getElementById('sidebar'),
    groups: getToolGroups(),
    version: store.version,
    onSearch: () => palette?.open()
  });

  topbar = createTopbar({
    container: document.getElementById('topbar'),
    onToggleTheme: () => toggleTheme(),
    onOpenAbout: () => router?.go('about')
  });

  const context = { store, version: store.version };
  router = createRouter({
    view: document.getElementById('view'),
    context,
    onChange: (tool) => {
      sidebar.setActive(tool.id);
      topbar.setTool(tool);
      store.setSettings({ lastTool: tool.id });
    }
  });

  palette = createPalette({ onSelect: (id) => router.go(id) });

  store.subscribe(() => topbar.syncThemeIcon());
  window.toolbox.nav.onGo((id) => router.go(id));

  const startTool = store.settings.lastTool || 'home';
  await router.start(startTool);
  document.title = `个人工具箱 v${store.version}`;

  window.__toolboxReady = true;
  window.__toolboxDebug = {
    store,
    router,
    errors: rendererErrors,
    version: store.version,
    appInfo: store.appInfo,
    getToolGroups
  };

  document.body.classList.add('is-ready');
  setTimeout(() => document.getElementById('boot')?.remove(), 320);

  window.addEventListener('beforeunload', () => {
    store.flush();
  });

  if (new URLSearchParams(location.search).has('smoke')) {
    const { runSmoke } = await import('./dev/smoke.js');
    await runSmoke(window.__toolboxDebug);
  }
}

boot().catch((error) => {
  console.error('[boot]', error);
  renderFatal(error);
});
