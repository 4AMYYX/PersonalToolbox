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
import { initEnvironmentInputs } from './core/environment-input.js';
import { confirmDialog } from './core/modal.js';
import { toast } from './core/toast.js';
import { initLiquidGlass } from './core/liquid-glass.js';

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
  if (store.credentials || store.credentialsStored) {
    try {
      await store.clearCredentials();
    } catch (error) {
      console.error('[app] 清理旧版自动回填凭据失败', error);
    }
  }
  initTheme();
  initInputContextActions();
  initEnvironmentInputs();
  const glass = initLiquidGlass();

  let router = null;
  let palette = null;
  let topbar = null;
  let restartPending = false;

  const sidebar = createSidebar({
    container: document.getElementById('sidebar'),
    groups: getToolGroups(),
    version: store.version,
    onSearch: () => palette?.open()
  });

  topbar = createTopbar({
    container: document.getElementById('topbar'),
    onToggleTheme: () => toggleTheme(),
    onOpenAbout: () => router?.go('about'),
    onRestart: async () => {
      if (restartPending) return;
      restartPending = true;
      const confirmed = await confirmDialog({
        title: '重启客户端',
        description: '客户端将关闭并重新启动。当前未保存的临时报文可能会丢失。',
        confirmText: '立即重启',
        cancelText: '取消'
      });
      if (!confirmed) {
        restartPending = false;
        return;
      }

      try {
        await router?.prepareForRestart();
        await store.flush();
        await window.toolbox.app.restart();
      } catch (error) {
        restartPending = false;
        toast(`重启客户端失败：${error?.message || error}`, { tone: 'error' });
      }
    }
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
  window.toolbox.nav.onDirectoryToggle((id) => sidebar.toggleDirectory(id));

  const startTool = store.settings.lastTool || 'home';
  await router.start(startTool);
  document.title = `接口测试工具箱 v${store.version}`;

  window.__toolboxReady = true;
  window.__toolboxDebug = {
    store,
    router,
    errors: rendererErrors,
    version: store.version,
    appInfo: store.appInfo,
    getToolGroups,
    glass
  };

  document.body.classList.add('is-ready');
  setTimeout(() => document.getElementById('boot')?.remove(), 320);

  window.addEventListener('beforeunload', () => {
    store.flush();
  });

  if (new URLSearchParams(location.search).has('smoke')) {
    if (new URLSearchParams(location.search).has('envmenu')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        router.go('environment');
        await new Promise(resolve => setTimeout(resolve, 280));
        const sidebarToggle = document.querySelector('[data-testid="sidebar-toggle"]');
        if (document.querySelector('.app-shell').classList.contains('is-sidebar-collapsed')) sidebarToggle.click();
        await new Promise(resolve => setTimeout(resolve, 120));
        const nav = document.querySelector('.sidebar-nav');
        nav.scrollTop = nav.scrollHeight;
        await new Promise(resolve => setTimeout(resolve, 180));
        const directory = document.querySelector('[data-directory-id="group-system"]');
        record('环境管理目录名称正确', directory?.querySelector('.nav-folder__label')?.textContent === '环境管理');
        record('环境变量入口位于环境管理下', directory?.parentElement?.querySelector('[data-tool="environment"]') !== null);
        record('环境管理目录在截图中可见', Boolean(directory?.getClientRects().length));
        await window.toolbox.smoke.capture('environment-management');
      } catch (error) { record('环境管理页面截图异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('update')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const scope = await window.toolbox.smoke.updateFixtures();
        if (scope.onlyDecompile) {
          const { runJavaDecompileSmoke } = await import('./dev/java-decompile-smoke.js');
          await runJavaDecompileSmoke({ ...window.__toolboxDebug, record });
        } else {
          const { runArchiveUpdateSmoke } = await import('./dev/archive-update-smoke.js');
          await runArchiveUpdateSmoke({ ...window.__toolboxDebug, record });
        }
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('更新工具专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('tabular')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const { runTabularSmoke } = await import('./dev/tabular-smoke.js');
        await runTabularSmoke({ ...window.__toolboxDebug, record });
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('RES 专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('diff')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const { runDiffSmoke } = await import('./dev/diff-smoke.js');
        await runDiffSmoke({ ...window.__toolboxDebug, record });
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('文本对比专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('text')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const { runTextInteractionsSmoke } = await import('./dev/text-interactions-smoke.js');
        await runTextInteractionsSmoke({ ...window.__toolboxDebug, record });
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('文本交互专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('crypto')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const { runCryptoSmoke } = await import('./dev/crypto-smoke.js');
        await runCryptoSmoke({ ...window.__toolboxDebug, record });
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('加解密专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('sidebar')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const { runSidebarSmoke } = await import('./dev/sidebar-smoke.js');
        await runSidebarSmoke({ ...window.__toolboxDebug, record });
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('侧栏专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('expanded')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const { runExpandedPlatformsSmoke } = await import('./dev/expanded-platforms-smoke.js');
        await runExpandedPlatformsSmoke({ ...window.__toolboxDebug, record });
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('平台扩展专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('logistics')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const { runLogisticsSmoke } = await import('./dev/logistics-smoke.js');
        await runLogisticsSmoke({ ...window.__toolboxDebug, record });
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('物流云专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    if (new URLSearchParams(location.search).has('material')) {
      const results = [];
      const record = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
      try {
        const { runLiquidMaterialSmoke } = await import('./dev/liquid-material-smoke.js');
        await runLiquidMaterialSmoke({ ...window.__toolboxDebug, record });
        record('运行时错误为零', rendererErrors.length === 0, rendererErrors.join('\n'));
      } catch (error) { record('材质专项异常', false, error?.stack || error); }
      await window.toolbox.smoke.done({ results, version: store.version });
      return;
    }
    const { runJdRegressionSmoke } = await import('./dev/jd-regression-smoke.js');
    await runJdRegressionSmoke(window.__toolboxDebug);
    const { runSmoke } = await import('./dev/smoke.js');
    await runSmoke(window.__toolboxDebug);
  }
}

boot().catch((error) => {
  console.error('[boot]', error);
  renderFatal(error);
});
