import { h, clear } from './dom.js';
import { getTool } from './registry.js';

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
  let mountToken = 0;

  function parseHash() {
    const match = location.hash.match(/^#\/([a-z0-9-]+)/);
    return match ? match[1] : '';
  }

  function resolve(id) {
    return getTool(id) ? id : 'home';
  }

  async function mount(id) {
    const tool = getTool(resolve(id));
    const token = ++mountToken;

    if (current?.cleanup) {
      try {
        await current.cleanup();
      } catch (error) {
        console.error(`[router] 卸载 ${current.id} 失败`, error);
      }
    }
    current = null;
    clear(view);
    view.classList.toggle('view--fixed', Boolean(tool.fixedViewport));
    view.dataset.tool = tool.id;

    const root = h('div', { class: 'tool-root', dataset: { tool: tool.id } });
    view.appendChild(root);

    try {
      const cleanup = await tool.mount(root, context);
      if (token !== mountToken) {
        if (typeof cleanup === 'function') cleanup();
        return;
      }
      current = { id: tool.id, cleanup: typeof cleanup === 'function' ? cleanup : null };
    } catch (error) {
      console.error(`[router] 挂载 ${tool.id} 失败`, error);
      clear(root);
      root.appendChild(renderError(tool, error));
      current = { id: tool.id, cleanup: null };
    }

    view.scrollTop = 0;
    document.title = `${tool.title} · 个人工具箱 v${context.version}`;
    onChange?.(tool);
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
    mount(target);
  }

  async function prepareForRestart() {
    const active = current;
    current = null;
    if (active?.cleanup) {
      try {
        await active.cleanup();
      } catch (error) {
        console.error(`[router] 重启前卸载 ${active.id} 失败`, error);
      }
    }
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
    refresh: () => (current ? mount(current.id) : undefined),
    currentId: () => current?.id || null
  };

  context.router = api;
  return api;
}
