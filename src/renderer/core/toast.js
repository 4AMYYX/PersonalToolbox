import { h } from './dom.js';
import { icon } from './icons.js';

const TONE_ICON = {
  success: 'check-circle',
  error: 'x-circle',
  info: 'info',
  warning: 'alert'
};

let root = null;

function ensureRoot() {
  if (!root) root = document.getElementById('toast-root');
  return root;
}

export function toast(message, { tone = 'info', duration = 2400 } = {}) {
  const container = ensureRoot();
  if (!container) return;

  const item = h(
    'div',
    { class: `toast toast--${tone}`, role: 'status' },
    icon(TONE_ICON[tone] || 'info', 18),
    h('span', { class: 'toast__text', text: String(message) })
  );

  container.appendChild(item);
  requestAnimationFrame(() => item.classList.add('is-visible'));

  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    item.classList.remove('is-visible');
    setTimeout(() => item.remove(), 220);
  };

  const timer = setTimeout(remove, duration);
  item.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });

  while (container.children.length > 3) {
    container.firstElementChild?.remove();
  }
}
