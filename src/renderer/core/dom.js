/**
 * 极简 DOM 构建工具。所有动态文本走 textContent，避免 XSS；
 * 只有明确传入 `html` 的受信任常量才使用 innerHTML。
 */

const BOOLEAN_PROPS = new Set([
  'disabled',
  'checked',
  'selected',
  'hidden',
  'readOnly',
  'required',
  'autofocus',
  'multiple',
  'open'
]);

function appendChildren(node, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) {
      appendChildren(node, child);
    } else if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
}

export function h(tag, props, ...children) {
  const node = document.createElement(tag);

  if (props && (typeof props !== 'object' || Array.isArray(props))) {
    children.unshift(props);
    props = {};
  }

  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;

    if (key === 'class') {
      node.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key === 'html') {
      node.innerHTML = String(value);
    } else if (key === 'dataset') {
      Object.assign(node.dataset, value);
    } else if (key === 'style') {
      if (typeof value === 'object') Object.assign(node.style, value);
      else node.setAttribute('style', String(value));
    } else if (key === 'ref' && typeof value === 'function') {
      value(node);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'value') {
      node.value = value;
    } else if (BOOLEAN_PROPS.has(key)) {
      node[key] = Boolean(value);
    } else {
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }

  appendChildren(node, children);
  return node;
}

export function frag(...children) {
  const fragment = document.createDocumentFragment();
  appendChildren(fragment, children);
  return fragment;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function qs(selector, root = document) {
  return root.querySelector(selector);
}

export function qsa(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

export function listen(node, type, handler, options) {
  node.addEventListener(type, handler, options);
  return () => node.removeEventListener(type, handler, options);
}

export function setHidden(node, hidden) {
  if (node) node.hidden = Boolean(hidden);
}

export function toggleClass(node, className, force) {
  if (node) node.classList.toggle(className, force);
}
