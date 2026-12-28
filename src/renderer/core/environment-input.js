import { h } from './dom.js';

let metadata = null;
let pending = null;
export function invalidateEnvironment() { metadata = null; pending = null; }
export async function environmentMetadata() {
  if (metadata) return metadata;
  if (!pending) pending = window.toolbox.environment.action('list').then(value => (metadata = value)).finally(() => { pending = null; });
  return pending;
}

export function initEnvironmentInputs() {
  const menu = h('div', { class: 'env-suggestions', role: 'listbox', 'aria-label': '环境变量', hidden: true });
  document.body.append(menu);
  let target = null, entries = [], selected = 0, generation = 0;
  const hide = () => { generation++; target = null; menu.hidden = true; };
  function eligible(node) {
    return (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement &&
      ['text','search','url','email','tel','password'].includes(node.type)) &&
      !node.readOnly && !node.disabled && !node.closest('[data-no-env]');
  }
  function position() {
    if (!target?.isConnected) return hide();
    const r = target.getBoundingClientRect(), width = Math.min(320, Math.max(190, r.width));
    menu.style.width = width + 'px';
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - width - 8)) + 'px';
    const height = menu.offsetHeight;
    menu.style.top = (r.bottom + height + 8 <= innerHeight ? r.bottom + 4 : Math.max(8, r.top - height - 4)) + 'px';
  }
  function highlight() {
    [...menu.querySelectorAll('[role="option"]')].forEach((node, i) => {
      node.classList.toggle('is-active', i === selected);
      node.setAttribute('aria-selected', String(i === selected));
    });
    menu.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }
  function choose(name) {
    const node = target;
    if (!node) return;
    node.value = '{' + name + '}';
    hide(); node.focus();
    try { node.setSelectionRange?.(node.value.length, node.value.length); } catch { /* email inputs do not support selection */ }
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }
  async function suggest(node) {
    const match = eligible(node) && /^\{([A-Za-z_][A-Za-z0-9_.-]*|)$/.exec(node.value);
    if (!match) return hide();
    const request = ++generation;
    try {
      const data = await environmentMetadata();
      if (request !== generation || document.activeElement !== node) return;
      const env = data.environments.find(e => e.id === data.active);
      entries = (env?.variables || []).filter(v => v.name.toLowerCase().includes(match[1].toLowerCase()));
      target = node; selected = 0;
      menu.replaceChildren(h('div', { class: 'env-suggestions__head', text: env?.name || '环境变量' }),
        ...entries.map(v => h('button', { type: 'button', role: 'option', tabIndex: -1,
          class: 'env-suggestions__item', onmousedown: e => e.preventDefault(), onclick: () => choose(v.name) },
          h('span', { text: '{' + v.name + '}' }), h('small', { text: v.secret ? '密钥' : '变量' }))),
        ...(entries.length ? [] : [h('div', { class: 'env-suggestions__head', text: '没有匹配的变量' })]));
      menu.hidden = false; position(); highlight();
    } catch { hide(); }
  }
  document.addEventListener('input', e => { void suggest(e.target); });
  document.addEventListener('focusin', e => { if (eligible(e.target)) void suggest(e.target); });
  document.addEventListener('focusout', e => { if (e.target === target) hide(); });
  document.addEventListener('keydown', e => {
    if (menu.hidden || e.target !== target) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); }
    else if (entries.length && ['ArrowDown','ArrowUp','Enter'].includes(e.key)) {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Enter') choose(entries[selected].name);
      else { selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length; highlight(); }
    }
  }, true);
  document.addEventListener('pointerdown', e => { if (!menu.contains(e.target) && e.target !== target) hide(); });
  document.addEventListener('scroll', () => { if (!menu.hidden) position(); }, true);
  window.addEventListener('resize', () => { if (!menu.hidden) position(); });
}
