import { h, clear } from './dom.js';
import { getTool } from './registry.js';
import { capturePageState, restorePageState } from './page-state.js';

function renderError(tool, error) {
  return h(
    'div',
    { class: 'route-error' },
    h('div', { class: 'route-error__icon' }, '!'),
    h('h1', { text: '页面加载失败' }),
    h('p', { text: `工具「${tool.title}」在挂载时抛出异常。` }),
    h('pre', { class: 'route-error__detail', text: String(error?.stack || error) }),
    h(
      'div',
      { class: 'route-error__actions' },
      h('button', {
        class: 'btn btn--primary',
        type: 'button',
        onclick: () => {
          location.hash = '#/home';
        },
        text: '回到首页'
      }),
      h('button', {
        class: 'btn',
        type: 'button',
        onclick: () => location.reload(),
        text: '重新加载'
      })
    )
  );
}

export function createRouter({ view, context, onChange }) {
  let current = null;
  const cache = new Map();
  let pending = Promise.resolve();

  function parseHash() {
    const match = location.hash.match(/^#\/([a-z0-9-]+)/);
    return match ? match[1] : '';
  }

  function resolve(id) {
    return getTool(id) ? id : 'home';
  }

  async function performMount(id, { fresh = false } = {}) {
    const tool = getTool(resolve(id));
    if (current) {
      current.scrollTop = view.scrollTop;
      if (current.keepAlive) {
        current.pageState = capturePageState(current.root);
        current.cleanup?.deactivate?.();
        current.root.remove();
      } else {
        await current.cleanup?.();
      }
    }
    current = null;
    if (fresh && cache.has(tool.id)) {
      await cache.get(tool.id).cleanup?.();
      cache.delete(tool.id);
    }
    clear(view);
    view.classList.toggle('view--fixed', Boolean(tool.fixedViewport));
    view.dataset.tool = tool.id;
    let entry = cache.get(tool.id);
    if (entry) {
      view.appendChild(entry.root);
      entry.cleanup?.activate?.();
      restorePageState(entry.pageState);
    } else {
      const root = h('div', { class: 'tool-root', dataset: { tool: tool.id } });
      view.appendChild(root);
      entry = { id: tool.id, root, scrollTop: 0, keepAlive: Boolean(tool.keepAlive), cleanup: null };
      try {
        const cleanup = await tool.mount(root, context);
        entry.cleanup = typeof cleanup === 'function' ? cleanup : null;
        if (entry.keepAlive) cache.set(tool.id, entry);
      } catch (error) {
        console.error(`[router] 挂载 ${tool.id} 失败`, error);
        clear(root);
        root.appendChild(renderError(tool, error));
      }
    }
    current = entry;
    view.scrollTop = entry.scrollTop;
    document.title = `${tool.title} · 接口测试工具箱 v${context.version}`;
    onChange?.(tool);
  }

  function mount(id, options) {
    // Serialize route changes so a slower mount cannot replace a newer page.
    pending = pending.then(() => performMount(id, options));
    pending = pending.catch((error) => console.error('[router]', error));
    return pending;
  }

  function go(id, { replace = false } = {}) {
    const target = resolve(id);
    const hash = `#/${target}`;
    if (location.hash === hash) {
      if (!current || current.id !== target) mount(target);
      return;
    }
    if (replace) {
      history.replaceState(null, '', hash);
      mount(target);
    } else {
      location.hash = hash;
    }
  }

  function start(defaultId = 'home') {
    const id = parseHash() || defaultId;
    const target = resolve(id);
    if (location.hash !== `#/${target}`) history.replaceState(null, '', `#/${target}`);
    return mount(target);
  }

  async function prepareForRestart() {
    await pending;
    if (current && !current.keepAlive) await current.cleanup?.();
    current = null;
    for (const entry of cache.values()) await entry.cleanup?.();
    cache.clear();
    clear(view);
    return true;
  }

  window.addEventListener('hashchange', () => {
    const id = parseHash();
    if (!id) {
      go('home', { replace: true });
      return;
    }
    if (!current || current.id !== id) mount(id);
  });

  const api = {
    start,
    go,
    prepareForRestart,
    refresh: () => (current ? mount(current.id, { fresh: true }) : undefined),
    currentId: () => current?.id || null
  };

  context.router = api;
  return api;
}
