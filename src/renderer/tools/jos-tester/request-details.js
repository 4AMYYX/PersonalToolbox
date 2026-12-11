import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';

const SOURCE_LABELS = {
  header: '请求头',
  query: 'Query 参数',
  body: '请求报文'
};

function maskSecret(secret) {
  const value = String(secret ?? '');
  return value ? '••••••••' : '';
}

function formatTime(value) {
  const date = new Date(Number(value));
  if (!Number.isFinite(date.getTime())) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(date);
}

export function createRequestDetailsDrawer() {
  const body = h('div', { class: 'request-details__body' });
  const mask = h('div', { class: 'drawer-mask' });
  const drawer = h(
    'aside',
    { class: 'drawer request-details', 'aria-hidden': 'true', 'aria-label': '请求详情', 'data-testid': 'jos-request-details' },
    h(
      'div',
      { class: 'drawer__head' },
      h('div', {},
        h('h2', { text: '请求详情' }),
        h('p', { text: '显示最近一次发送的请求快照与签名过程。修改当前参数不会改写这份记录。' })
      ),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: () => close() }, icon('close', 17))
    ),
    body
  );
  document.body.append(mask, drawer);

  let isOpen = false;
  let currentSnapshot = null;
  let activeTab = 'headers';

  function renderTable(entries, { secretKey = '' } = {}) {
    const table = h('div', { class: 'request-details__table' });
    for (const [key, rawValue] of entries) {
      const value = String(rawValue ?? '');
      const masked = secretKey && key.toLowerCase() === secretKey.toLowerCase();
      table.appendChild(h('div', { class: 'request-details__row' },
        h('code', { class: 'request-details__key', text: key }),
        h('code', { class: 'request-details__value', text: masked ? maskSecret(value) : (value || '（空）'), title: masked ? '已遮罩' : value })
      ));
    }
    if (!entries.length) table.appendChild(h('p', { class: 'request-details__empty', text: '没有发送此类参数。' }));
    return table;
  }

  function renderTabContent() {
    clear(bodyContent);
    if (!currentSnapshot) {
      bodyContent.appendChild(h('div', { class: 'request-details__empty-state' },
        h('span', { class: 'empty__icon' }, icon('terminal', 20)),
        h('strong', { text: '还没有已发送的请求' }),
        h('span', { text: '发送请求后，这里会显示当次实际发送的参数和签名。' })
      ));
      return;
    }

    if (activeTab === 'headers') {
      bodyContent.appendChild(h('div', { class: 'request-details__section' },
        h('h3', { text: '实际发送的请求头' }),
        h('p', { class: 'request-details__note', text: `${currentSnapshot.method} · ${formatTime(currentSnapshot.sentAt)} · App-Secret 已遮罩` }),
        renderTable(Object.entries(currentSnapshot.headers || {}), { secretKey: 'X-JOS-App-Secret' })
      ));
      return;
    }

    if (activeTab === 'query') {
      bodyContent.appendChild(h('div', { class: 'request-details__section' },
        h('h3', { text: '本次请求参数' }),
        h('p', { class: 'request-details__note', text: currentSnapshot.url || '' }),
        renderTable((currentSnapshot.queryParams || []).map(({ key, value }) => [key, value]))
      ));
      return;
    }

    const entries = Array.isArray(currentSnapshot.sortedEntries) ? currentSnapshot.sortedEntries : [];
    const secret = String(currentSnapshot.secret || '');
    const secretLabel = maskSecret(secret) || '（空）';
    const canonical = `${secret ? `${secretLabel}（App-Secret）` : ''}${entries.map(({ key, value }) => `${key}${value}`).join('')}${secret ? `${secretLabel}（App-Secret）` : ''}`;
    bodyContent.appendChild(h('div', { class: 'request-details__section' },
      h('h3', { text: '签名过程' }),
      h('div', { class: 'request-details__sign' },
        h('span', { text: '算法' }), h('code', { text: 'MD5 · 大写十六进制' }),
        h('span', { text: 'X-JOS-Sign' }), h('code', { class: 'request-details__sign-value', text: currentSnapshot.sign || '—' })
      ),
      h('h4', { text: '排序后的签名参数' }),
      renderTable(entries.map(({ key, value, source }) => [`${key} · ${SOURCE_LABELS[source] || source}`, value])),
      h('h4', { text: '签名拼接原文（App-Secret 已遮罩）' }),
      h('pre', { class: 'request-details__canonical', text: canonical || '—' })
    ));
  }

  const tabs = h('div', { class: 'request-details__tabs', role: 'tablist' });
  const bodyContent = h('div', { class: 'request-details__content' });
  const tabButtons = new Map();
  for (const [id, label] of [['headers', '请求头'], ['query', '请求参数'], ['signature', '签名逻辑']]) {
    const button = h('button', {
      type: 'button', class: 'tabs__btn', role: 'tab', 'aria-selected': 'false',
      onclick: () => {
        activeTab = id;
        for (const [key, node] of tabButtons) {
          node.classList.toggle('is-active', key === id);
          node.setAttribute('aria-selected', key === id ? 'true' : 'false');
        }
        renderTabContent();
      }
    }, label);
    tabButtons.set(id, button);
    tabs.appendChild(button);
  }
  const tabsRoot = h('div', { class: 'tabs request-details__tabs-wrap' }, tabs);
  body.append(tabsRoot, bodyContent);

  function setSnapshot(snapshot) {
    currentSnapshot = snapshot || null;
    renderTabContent();
  }

  function open(snapshot = currentSnapshot) {
    setSnapshot(snapshot);
    isOpen = true;
    drawer.classList.add('is-open');
    mask.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    setTimeout(() => tabButtons.get(activeTab)?.focus(), 80);
  }

  function close() {
    isOpen = false;
    drawer.classList.remove('is-open');
    mask.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
  }

  mask.addEventListener('click', close);
  function onKeyDown(event) {
    if (event.key === 'Escape' && isOpen) close();
  }
  document.addEventListener('keydown', onKeyDown);

  return {
    open,
    close,
    setSnapshot,
    destroy() {
      document.removeEventListener('keydown', onKeyDown);
      mask.remove();
      drawer.remove();
    }
  };
}
