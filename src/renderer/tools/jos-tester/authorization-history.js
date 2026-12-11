import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';

function mask(value) {
  const text = String(value ?? '');
  if (!text) return '（空）';
  if (text.length <= 8) return `${text.slice(0, 2)}••••`;
  return `${text.slice(0, 4)}••••${text.slice(-4)}`;
}

function formatTime(value) {
  const date = new Date(Number(value));
  if (!Number.isFinite(date.getTime())) return '保存时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(date);
}

export function createAuthorizationHistoryDialog({ onSelect } = {}) {
  const list = h('div', { class: 'auth-history__list', 'data-testid': 'jos-auth-history-list' });
  const count = h('span', { class: 'badge badge--outline', text: '0 条' });
  const overlay = h('div', { class: 'modal-overlay auth-history-overlay', hidden: true });
  const card = h(
    'div',
    { class: 'auth-history-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '历史授权参数' },
    h('div', { class: 'auth-history-card__head' },
      h('div', {},
        h('h2', { text: '历史授权参数' }),
        h('p', { text: '仅展示已保存的 App-Key、Access-Token 和 App-Secret；选择一组即可填回请求头。' })
      ),
      count,
      h('button', { class: 'icon-btn', type: 'button', title: '关闭', 'aria-label': '关闭', onclick: () => close() }, icon('close', 16))
    ),
    h('div', { class: 'auth-history__tree' },
      h('div', { class: 'auth-history__level auth-history__platform' }, icon('database', 16), h('strong', { text: '京东 SP-API 平台' })),
      h('div', { class: 'auth-history__branch' },
        h('div', { class: 'auth-history__level auth-history__section' }, icon('code', 15), h('strong', { text: '请求头' })),
        list
      )
    )
  );
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  let isOpen = false;
  let hideTimer = null;

  function render(records = []) {
    clear(list);
    count.textContent = `${records.length} 条`;
    if (!records.length) {
      list.appendChild(h('div', { class: 'auth-history__empty' },
        h('span', { class: 'empty__icon' }, icon('key', 18)),
        h('strong', { text: '还没有保存过授权参数' }),
        h('span', { text: '填写三项凭证后，点击“保存当前授权参数”。' })
      ));
      return;
    }

    [...records].reverse().forEach((record, index) => {
      const apply = h('button', {
        type: 'button',
        class: 'auth-history__apply',
        'data-testid': 'jos-auth-history-item',
        onclick: () => {
          close();
          onSelect?.(record);
        }
      },
        h('span', { class: 'auth-history__record-title' },
          h('strong', { text: `授权参数 ${records.length - index}` }),
          h('span', { class: 'auth-history__time', text: formatTime(record.at) })
        ),
        h('span', { class: 'auth-history__credential' },
          h('code', { text: 'X-JOS-App-Key' }), h('span', { text: mask(record.appKey) })
        ),
        h('span', { class: 'auth-history__credential' },
          h('code', { text: 'X-JOS-Access-Token' }), h('span', { text: mask(record.token) })
        ),
        h('span', { class: 'auth-history__credential' },
          h('code', { text: 'X-JOS-App-Secret' }), h('span', { text: '••••••••' })
        ),
        h('span', { class: 'auth-history__select' }, '填入当前请求头', icon('chevron-right', 14))
      );
      list.appendChild(h('div', { class: 'auth-history__record' }, apply));
    });
  }

  function open(records) {
    isOpen = true;
    clearTimeout(hideTimer);
    render(Array.isArray(records) ? records : []);
    overlay.hidden = false;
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

  function onKeyDown(event) {
    if (event.key === 'Escape' && isOpen) close();
  }
  document.addEventListener('keydown', onKeyDown);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  return {
    open,
    close,
    destroy() {
      document.removeEventListener('keydown', onKeyDown);
      clearTimeout(hideTimer);
      overlay.remove();
    }
  };
}
