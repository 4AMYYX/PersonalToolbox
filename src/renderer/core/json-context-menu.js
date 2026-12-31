import { h } from './dom.js';
import { copyText } from './clipboard.js';
import { toast } from './toast.js';

/** Shared field operations for formatter and platform response trees. */
export function createJsonContextMenu(host, tree) {
  let target = null;
  const close = () => { if (menu.matches(':popover-open')) menu.hidePopover(); menu.hidden = true; target = null; };
  function valueText(value) {
    return typeof value === 'string' ? value : JSON.stringify(value);
  }
  async function copy(kind) {
    if (!target) return;
    const value = kind === 'path' ? target.jsonPath : target.jsonValue;
    const text = kind === 'path' ? value : valueText(value);
    const message = kind === 'path' ? '字段路径已复制' : '字段值已复制';
    close();
    if (text === '') {
      try { await window.toolbox.clipboard.write(''); toast(message, { tone: 'success' }); }
      catch { toast('复制失败，请重试', { tone: 'error' }); }
    } else await copyText(text, message);
  }
  function showLength() {
    if (!target) return;
    const text = valueText(target.jsonValue);
    const length = Array.from(text ?? '').length;
    close();
    toast(`值长度：${length} 个字符`, { tone: 'info' });
  }
  const menu = h('div', { class: 'input-context-menu json-key-menu', popover: 'manual', role: 'menu', 'aria-label': '字段操作', hidden: true },
    h('button', { class: 'input-context-menu__item', type: 'button', role: 'menuitem', onclick: () => void copy('value') }, '复制值'),
    h('button', { class: 'input-context-menu__item', type: 'button', role: 'menuitem', onclick: showLength }, '计算值长度'),
    h('button', { class: 'input-context-menu__item', type: 'button', role: 'menuitem', onclick: () => void copy('path') }, '复制路径'));
  host.append(menu);
  function open(event) {
    const node = event.target.closest?.('.json-tree__key, .json-tree__line[data-json-path]');
    if (!node || !tree.contains(node) || !tree.isConnected || !node.getClientRects().length) return;
    event.preventDefault();
    target = node;
    menu.hidden = false;
    // The top layer keeps viewport coordinates correct even during page entrance transforms.
    if (!menu.matches(':popover-open')) menu.showPopover();
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - rect.height - 8))}px`;
  }
  function pointer(event) { if (!menu.contains(event.target)) close(); }
  function key(event) {
    if (!menu.hidden && event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); close();
    }
  }
  function scroll(event) { if (!menu.contains(event.target)) close(); }
  // Responses can be replaced or switched while a menu is open. Never copy stale data.
  const observer = new MutationObserver(close);
  observer.observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  tree.addEventListener('contextmenu', open);
  document.addEventListener('pointerdown', pointer);
  document.addEventListener('keydown', key, true);
  document.addEventListener('scroll', scroll, true);
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);
  return { close, destroy() {
    observer.disconnect(); close(); menu.remove();
    tree.removeEventListener('contextmenu', open);
    document.removeEventListener('pointerdown', pointer);
    document.removeEventListener('keydown', key, true);
    document.removeEventListener('scroll', scroll, true);
    window.removeEventListener('resize', close);
    window.removeEventListener('blur', close);
  } };
}
