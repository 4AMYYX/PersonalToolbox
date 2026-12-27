import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { confirmDialog } from '../../core/modal.js';
import { store as appStore } from '../../core/store.js';
import { toast } from '../../core/toast.js';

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

export function createAuthorizationHistoryDialog({ onSelect, platformName, authorizationFields = [], store = appStore, parameterLocation = '请求头' } = {}) {
  const list = h('div', { class: 'auth-history__list', 'data-testid': 'jos-auth-history-list' });
  const count = h('span', { class: 'badge badge--outline', text: '0 条' });
  const overlay = h('div', { class: 'modal-overlay auth-history-overlay', hidden: true });
  const card = h(
    'div',
    { class: 'auth-history-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '历史授权参数' },
    h('div', { class: 'auth-history-card__head' },
      h('div', {},
        h('h2', { text: '历史授权参数' }),
        h('p', { text: parameterLocation === '请求头' ? '仅展示已保存的 App-Key、Access-Token 和 App-Secret；选择一组即可填回请求头。' : `仅展示当前平台已保存的 ${authorizationFields.map((field) => field.key).join('、')}；选择一组即可填回请求参数。` })
      ),
      count,
      h('button', { class: 'icon-btn', type: 'button', title: '关闭', 'aria-label': '关闭', onclick: () => close() }, icon('close', 16))
    ),
    h('div', { class: 'auth-history__tree' },
      h('div', { class: 'auth-history__level auth-history__platform' }, icon('database', 16), h('strong', { text: platformName || '平台' })),
      h('div', { class: 'auth-history__branch' },
        h('div', { class: 'auth-history__level auth-history__section' }, icon('code', 15), h('strong', { text: parameterLocation })),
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
      const credentialRows = authorizationFields.map((field) => h('span', { class: 'auth-history__credential' },
        h('code', { text: field.key }),
        h('span', { text: field.id === 'secret' ? '••••••••' : mask(record[field.id]) })
      ));
      const fill = h('div', { class: 'auth-history__info' },
        h('span', { class: 'auth-history__record-title' },
          h('strong', { text: `授权参数 ${records.length - index}` }),
          h('span', { class: 'auth-history__time', text: formatTime(record.at) })
        ),
        ...credentialRows
      );
      const remove = h('button', {
        type: 'button',
        class: 'btn btn--sm auth-history__delete',
        'data-testid': 'jos-auth-history-delete',
        onclick: async () => {
          const label = `授权参数 ${records.length - index}`;
          const confirmed = await confirmDialog({
            title: '删除这条授权参数？',
            description: `将删除${label}及其已加密保存的凭证。此操作不可撤销。`,
            confirmText: '删除',
            cancelText: '保留',
            danger: true
          });
          if (!confirmed) return;
          try {
            const result = await store.deleteCredentialHistory(record.id);
            if (result?.status === 'deleted') {
              toast('授权历史已删除', { tone: 'success' });
            } else {
              toast('该授权记录已不存在', { tone: 'warning' });
            }
            render(store.credentialHistory);
          } catch (error) {
            toast(`删除授权参数失败：${error?.message || error}`, { tone: 'error' });
          }
        }
      }, icon('trash', 13), h('span', { text: '删除' }));
      const fillButton = h('button', {
        type: 'button',
        class: 'btn btn--sm btn--primary auth-history__fill-action',
        'data-testid': 'jos-auth-history-item',
        onclick: () => {
          close();
          onSelect?.(record);
        }
      }, h('span', { text: '填入' }), icon('chevron-right', 13));
      list.appendChild(h('div', { class: 'auth-history__record', 'data-testid': 'jos-auth-history-record' },
        fill,
        h('div', { class: 'auth-history__actions' }, remove, fillButton)
      ));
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
