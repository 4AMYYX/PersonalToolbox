import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { confirmDialog } from '../../core/modal.js';
import { toast } from '../../core/toast.js';
import { mountJosTester } from './view.js';
import { capturePageState, restorePageState } from '../../core/page-state.js';

// A request owns its DOM, response, timers and editing session. Only history and
// saved authorization records are shared. No credentials from another tab leak in.
function isolatedContext(ctx) {
  let jos = { ...structuredClone(ctx.store.settings.jos || {}), drafts: {}, domainSelected: false };
  let session = { headers: null, timestampMode: null, queriesByApi: {} };
  const requestStore = new Proxy(ctx.store, {
    get(target, key) {
      if (key === 'settings') return { ...target.settings, jos: { ...jos, addressConfig: target.settings.jos?.addressConfig, parameterConfig: target.settings.jos?.parameterConfig } };
      if (key === 'setSettings') return (patch) => { jos = { ...jos, ...patch.jos }; };
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  return { ...ctx, requestStore, parameterSession: {
    get: () => structuredClone(session),
    save: (rows) => { session.headers = structuredClone(rows); }
  } };
}

export function mountRequestWorkspace(container, ctx) {
  const idPrefix = ctx.platform ? `${ctx.platform.id}-` : '';
  const workspace = h('div', { class: 'request-workspace' });
  const tabs = h('div', { class: 'request-tabs', role: 'tablist', 'aria-label': '请求页签', 'data-testid': 'jos-request-tabs' });
  const host = h('div', { class: 'request-workspace__host' });
  workspace.append(host);
  container.append(workspace);
  const requests = [];
  let nextId = 1;
  let active = null;
  let closing = false;
  let destroyed = false;

  function suspend(entry) {
    entry.pageState = capturePageState(entry.root);
    entry.cleanup.deactivate?.();
    for (const portal of entry.portals) entry.parked.append(portal);
    entry.root.remove();
  }

  function resume(entry) {
    host.append(entry.root);
    entry.root.querySelector('.jos-head').after(tabs);
    document.body.append(...entry.portals);
    entry.cleanup.activate?.();
    restorePageState(entry.pageState);
  }

  function select(entry) {
    if (active === entry) return;
    if (active) suspend(active);
    active = entry;
    resume(entry);
    renderTabs();
  }

  async function close(entry) {
    if (closing) return;
    if (entry.cleanup.isSending()) {
      toast('此请求正在发送，请等待完成后关闭页签', { tone: 'warning' });
      return;
    }
    closing = true;
    try {
      if (entry.cleanup.hasWork() && !await confirmDialog({
        title: `关闭请求 ${entry.id}？`, description: '此页签的参数、报文和响应将被丢弃，已保存的请求历史仍会保留。',
        confirmText: '关闭页签', cancelText: '取消', danger: true
      })) return;
      if (destroyed) return;
      const index = requests.indexOf(entry);
      if (entry === active) { suspend(entry); active = null; }
      entry.cleanup();
      requests.splice(index, 1);
      if (!requests.length) add();
      else if (!active) select(requests[Math.min(index, requests.length - 1)]);
      else renderTabs();
    } finally { closing = false; }
  }

  function renderTabs() {
    tabs.replaceChildren(...requests.map((entry) => h('div', { class: `request-tab-group${entry === active ? ' is-active' : ''}` },
      h('button', {
        class: 'request-tab', type: 'button', role: 'tab', id: `${idPrefix}request-tab-${entry.id}`,
        'aria-selected': String(entry === active), 'aria-controls': `${idPrefix}request-panel-${entry.id}`,
        tabIndex: entry === active ? 0 : -1, 'data-request-id': entry.id,
        onclick: () => select(entry), text: `请求 ${entry.id}`
      }),
      h('button', { class: 'request-tab-close', type: 'button', 'aria-label': `关闭请求 ${entry.id}`, onclick: () => close(entry) }, icon('close', 12))
    )), h('button', { class: 'request-tab-add', type: 'button', 'aria-label': '新增请求', 'data-testid': 'jos-request-add', onclick: () => add() }, icon('plus', 15), '新增请求'));
  }

  function add({ focus = true } = {}) {
    const id = nextId++;
    const root = h('div', { class: 'request-instance', id: `${idPrefix}request-panel-${id}`, role: 'tabpanel', 'aria-labelledby': `${idPrefix}request-tab-${id}` });
    // Mount attached so editors can measure their initial dimensions.
    if (active) suspend(active);
    const entry = { id, root, parked: document.createDocumentFragment(), portals: [], cleanup: null };
    const before = new Set(document.body.children);
    host.append(root);
    entry.cleanup = mountJosTester(root, id === 1 ? ctx : isolatedContext(ctx));
    root.querySelector('.jos-head').after(tabs);
    entry.portals = [...document.body.children].filter((node) => !before.has(node));
    requests.push(entry);
    active = entry;
    renderTabs();
    if (focus) tabs.querySelector(`[data-request-id="${id}"]`)?.focus({ preventScroll: true });
  }

  tabs.addEventListener('keydown', (event) => {
    if (!event.target.matches('[role="tab"]') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = requests.indexOf(active);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? requests.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + requests.length) % requests.length;
    select(requests[next]);
    tabs.querySelector('[aria-selected="true"]')?.focus();
  });
  add({ focus: false });
  const cleanup = () => {
    destroyed = true;
    for (const entry of requests) entry.cleanup();
    workspace.remove();
  };
  cleanup.deactivate = () => { if (active) suspend(active); };
  cleanup.activate = () => { if (active) resume(active); };
  return cleanup;
}
