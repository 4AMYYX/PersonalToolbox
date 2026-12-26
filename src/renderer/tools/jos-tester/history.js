import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { formatBytes, formatMs, truncate } from '../../core/format.js';

function formatTimestamp(value) {
  const date = new Date(Number(value));
  if (!Number.isFinite(date.getTime())) return '时间未知';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function statusClass(status) {
  if (status >= 200 && status < 300) return 'pill--ok';
  if (status >= 500 || status === 0) return 'pill--err';
  return 'pill--warn';
}

export function createHistoryDialog({ onSelect, onClear }) {
  const listNode = h('div', { class: 'history-list' });
  const countNode = h('span', { class: 'badge badge--outline', text: '0 条' });

  const overlay = h(
    'div',
    { class: 'modal-overlay history-overlay', hidden: true },
    h(
      'div',
      { class: 'history-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '请求历史' },
      h(
        'div',
        { class: 'history-card__head' },
        h(
          'div',
          {},
          h('h2', { text: '请求历史' }),
          h('p', { text: '最近 20 次发送记录，只保存在本机。' })
        ),
        countNode,
        h('button', { class: 'btn btn--sm btn--ghost', type: 'button', onclick: () => onClear?.(), text: '清空' }),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: () => close() }, icon('close', 17))
      ),
      listNode
    )
  );

  document.body.appendChild(overlay);

  let isOpen = false;
  let hideTimer = null;

  function render(entries) {
    clear(listNode);
    countNode.textContent = `${entries.length} 条`;

    if (!entries.length) {
      listNode.appendChild(
        h(
          'div',
          { class: 'empty' },
          h('span', { class: 'empty__icon' }, icon('history', 20)),
          h('strong', { text: '还没有请求记录' }),
          h('span', { text: '发送一次请求后，这里会保留接口、状态码与耗时。' })
        )
      );
      return;
    }

    for (const entry of entries) {
      listNode.appendChild(
        h(
          'button',
          {
            class: 'history-item',
            'data-history-id': entry.id,
            type: 'button',
            onclick: () => {
              close();
              onSelect?.(entry);
            }
          },
          h('span', { class: `pill ${statusClass(Number(entry.status))}`, text: entry.status ? String(entry.status) : '失败' }),
          h(
            'span',
            { class: 'history-item__main' },
            h(
              'span',
              { class: 'history-item__title' },
              h('strong', { text: entry.apiName || entry.apiId || '请求' }),
              h('span', { class: 'history-item__method mono', text: entry.method || 'POST' })
            ),
            h('span', { class: 'history-item__url mono', text: truncate(entry.url || '', 110) })
          ),
          h(
            'span',
            { class: 'history-item__meta' },
            h('span', { text: formatTimestamp(entry.at) }),
            entry.ms ? h('span', { text: formatMs(entry.ms) }) : null,
            entry.size ? h('span', { text: formatBytes(entry.size) }) : null
          )
        )
      );
    }
  }

  function open(entries) {
    isOpen = true;
    clearTimeout(hideTimer);
    overlay.hidden = false;
    render(Array.isArray(entries) ? entries : []);
    requestAnimationFrame(() => overlay.classList.add('is-open'));
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    overlay.classList.remove('is-open');
    hideTimer = setTimeout(() => {
      if (!isOpen) overlay.hidden = true;
    }, 180);
  }

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  function onKeyDown(event) {
    if (event.key === 'Escape' && isOpen) close();
  }
  document.addEventListener('keydown', onKeyDown);

  function destroy() {
    document.removeEventListener('keydown', onKeyDown);
    clearTimeout(hideTimer);
    overlay.remove();
  }

  return { open, close, destroy, isOpen: () => isOpen };
}
