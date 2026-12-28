import { h } from './dom.js';
import { icon } from './icons.js';

const LIMIT = 10000;
let nextId = 0;

export function literalMatches(source, term, limit = LIMIT) {
  if (!term || limit <= 0) return [];
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const result = [];
  for (const match of String(source).matchAll(pattern)) {
    result.push({ start: match.index, end: match.index + match[0].length });
    if (result.length >= limit) break;
  }
  return result;
}

function visible(node) {
  return node?.isConnected && node.getClientRects().length > 0 &&
    !node.closest('[hidden], [aria-hidden="true"]') && getComputedStyle(node).visibility !== 'hidden';
}

/** Read-only search: native controls are never replaced and refresh never focuses/selects them. */
export function createTextSearch(root, { getTargets, includeHiddenControls = false, onNavigate, getPaintTargets = () => [], captureFocus, restoreFocus }) {
  const id = ++nextId;
  const allName = `tool-find-${id}`, currentName = `tool-find-current-${id}`;
  const query = h('input', { class: 'input text-find__input', type: 'search', autocomplete: 'off',
    placeholder: '查找当前报文…', 'aria-label': '查找文本' });
  const count = h('span', { class: 'text-find__count', 'aria-live': 'polite', text: '输入查找内容' });
  const previous = h('button', { class: 'icon-btn', type: 'button', title: '上一个（Shift+Enter）', 'aria-label': '上一个匹配', onclick: () => navigate(-1) }, icon('arrow-up', 15));
  const next = h('button', { class: 'icon-btn', type: 'button', title: '下一个（Enter）', 'aria-label': '下一个匹配', onclick: () => navigate(1) }, icon('chevron-down', 15));
  const bar = h('div', { class: 'text-find', role: 'search', 'aria-label': '报文查找', 'data-no-env': '', hidden: true },
    icon('search', 15), query, count, previous, next,
    h('button', { class: 'icon-btn', type: 'button', title: '关闭查找（Esc）', 'aria-label': '关闭查找', onclick: () => close() }, icon('close', 15)));
  root.prepend(bar);
  let matches = [], index = -1, frame = 0, opened = false, suspended = false, composing = false;
  let origin = null, activeProxy = null;
  const controls = new Set();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`::highlight(${allName}) { background-color: #ffe18a; color: #322700; }
    ::highlight(${currentName}) { background-color: #ff9d38; color: #261400; }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

  function clearPaint() {
    CSS.highlights.delete(allName); CSS.highlights.delete(currentName);
    for (const control of controls) control.classList.remove('text-find-match', 'text-find-current');
    controls.clear();
  }
  function textMatches(element, limit = LIMIT) {
    const result = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode() && result.length < limit) {
      const node = walker.currentNode;
      if (!visible(node.parentElement) || node.parentElement.closest('button,textarea,input,script,style')) continue;
      for (const offsets of literalMatches(node.nodeValue, query.value, limit - result.length)) {
        const range = document.createRange();
        range.setStart(node, offsets.start); range.setEnd(node, offsets.end);
        result.push({ range, element: node.parentElement });
      }
    }
    return result;
  }
  function paint() {
    clearPaint();
    const ranges = matches.flatMap(match => match.range ? [match.range] : []);
    for (const target of getPaintTargets()) {
      if (ranges.length >= LIMIT) break;
      ranges.push(...textMatches(target, LIMIT - ranges.length).map(match => match.range));
    }
    CSS.highlights.set(allName, new Highlight(...ranges));
    for (const match of matches) if (match.control && !controls.has(match.control)) {
      match.control.classList.add('text-find-match'); controls.add(match.control);
    }
    const active = matches[index];
    if (active?.range) CSS.highlights.set(currentName, new Highlight(active.range));
    if (active?.control) active.control.classList.add('text-find-current');
    if (activeProxy?.isConnected && active) { activeProxy.classList.add('text-find-current'); controls.add(activeProxy); }
    count.textContent = matches.length ? `${index + 1} / ${matches.length}${matches.length === LIMIT ? '+' : ''}` : query.value ? '0 / 0' : '输入查找内容';
    previous.disabled = next.disabled = matches.length === 0;
  }
  function reveal() {
    const match = matches[index];
    if (!match) return;
    // Only deliberate find operations move a control selection, while focus stays in the find bar.
    activeProxy = onNavigate?.(match) || null;
    if (match.control && visible(match.control) && bar.contains(document.activeElement)) {
      match.control.setSelectionRange(match.start, match.end);
      const before = match.control.value.slice(0, match.start).split('\n');
      const style = getComputedStyle(match.control);
      const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
      match.control.scrollTop = Math.max(0, (before.length - 1) * lineHeight - match.control.clientHeight / 2);
      match.control.scrollLeft = Math.max(0, before.at(-1).length * parseFloat(style.fontSize) * 0.6 - match.control.clientWidth / 2);
    }
    const element = match.control || match.element;
    if (visible(element)) element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    paint();
  }
  function refresh(revealMatch = false) {
    if (!opened || suspended || !root.isConnected || composing) return;
    const old = matches[index];
    matches = [];
    if (query.value) for (const target of getTargets()) {
      if (!target || matches.length >= LIMIT) continue;
      if (target.matches('textarea,input')) {
        if ((!includeHiddenControls && !visible(target)) || target.type === 'password') continue;
        matches.push(...literalMatches(target.value, query.value, LIMIT - matches.length).map(offsets => ({ control: target, ...offsets })));
      } else if (visible(target)) matches.push(...textMatches(target, LIMIT - matches.length));
    }
    const retained = matches.findIndex(match => match.control && match.control === old?.control && match.start === old.start);
    index = matches.length ? retained >= 0 ? retained : Math.min(Math.max(index, 0), matches.length - 1) : -1;
    paint();
    if (revealMatch) reveal();
  }
  function schedule() {
    if (!opened || suspended || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; refresh(); });
  }
  function navigate(delta) {
    refresh();
    if (!matches.length) return;
    index = (index + delta + matches.length) % matches.length;
    reveal();
  }
  function open() {
    if (!opened || !bar.contains(document.activeElement)) {
      const element = document.activeElement;
      origin = { element, value: element?.value, start: element?.selectionStart, end: element?.selectionEnd, direction: element?.selectionDirection, adapter: captureFocus?.() };
    }
    opened = true; bar.hidden = false;
    refresh(); query.focus({ preventScroll: true }); query.select();
  }
  function close(restore = true) {
    const returnFocus = restore && bar.contains(document.activeElement);
    opened = false; bar.hidden = true; activeProxy = null;
    cancelAnimationFrame(frame); frame = 0; clearPaint(); matches = []; index = -1;
    if (returnFocus && restoreFocus?.(origin?.adapter)) { origin = null; return; }
    if (returnFocus && visible(origin?.element)) {
      origin.element.focus({ preventScroll: true });
      if (origin.value === origin.element.value && typeof origin.start === 'number')
        origin.element.setSelectionRange(origin.start, origin.end, origin.direction);
    }
    origin = null;
  }
  function modalOpen() { return document.querySelector('dialog[open], .modal-overlay.is-open, .drawer.is-open, .palette-overlay:not([hidden])'); }
  function onKey(event) {
    if (suspended || !root.isConnected || event.defaultPrevented || event.isComposing || event.keyCode === 229 || modalOpen()) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault(); event.stopPropagation(); open();
    } else if (opened && event.key === 'Escape' && root.contains(event.target)) {
      event.preventDefault(); event.stopPropagation(); close();
    }
  }
  query.addEventListener('input', event => { if (!event.isComposing && !composing) { index = -1; refresh(true); } });
  query.addEventListener('compositionstart', () => { composing = true; });
  query.addEventListener('compositionend', () => { composing = false; index = -1; refresh(true); });
  query.addEventListener('keydown', event => {
    if (!event.isComposing && !composing && event.keyCode !== 229 && event.key === 'Enter') {
      event.preventDefault(); event.stopPropagation(); navigate(event.shiftKey ? -1 : 1);
    }
  });
  const observer = new MutationObserver(records => {
    if (records.some(record => !bar.contains(record.target))) schedule();
  });
  const observe = () => observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  observe();
  root.addEventListener('input', schedule);
  root.addEventListener('click', schedule);
  document.addEventListener('keydown', onKey, true);
  return {
    close, refresh: schedule,
    deactivate() { suspended = true; observer.disconnect(); cancelAnimationFrame(frame); frame = 0; clearPaint(); },
    activate() { suspended = false; observe(); refresh(); },
    destroy() {
      close(false); observer.disconnect(); bar.remove();
      root.removeEventListener('input', schedule); root.removeEventListener('click', schedule);
      document.removeEventListener('keydown', onKey, true);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(style => style !== sheet);
    }
  };
}
