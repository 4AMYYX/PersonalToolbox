import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { copyText } from '../../core/clipboard.js';
import { toast } from '../../core/toast.js';

/**
 * 右侧凭据/签名抽屉。视图层负责数据，抽屉只负责展示与输入。
 */
export function createCredentialsDrawer({
  state,
  onCredentialsInput,
  onIdentityChange,
  onRememberChange,
  onClearCredentials,
  onOpenSettings,
  getHeadersText,
  getSignText
}) {
  const tokenInput = h('input', {
    class: 'input',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: 'X-JOS-Access-Token',
    'data-testid': 'jos-token'
  });
  const appKeyInput = h('input', {
    class: 'input',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: 'X-JOS-App-Key'
  });
  const secretInput = h('input', {
    class: 'input',
    type: 'password',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: 'X-JOS-App-Secret'
  });
  const revealButton = h('button', { class: 'btn btn--sm', type: 'button', text: '显示' });
  const identitySelect = h(
    'select',
    { class: 'select' },
    h('option', { value: 'vender', text: 'vender — 店铺范围数据' }),
    h('option', { value: 'supplier', text: 'supplier — 供应商简码范围数据' }),
    h('option', { value: 'userPin', text: 'userPin — 供应商 PIN 范围数据' })
  );
  const rememberInput = h('input', { type: 'checkbox' });
  const headersTable = h('table', { class: 'kv-table' });
  const timestampOut = h('code', { class: 'mono', text: '—' });
  const signOut = h('code', { class: 'mono sign-value', text: '—' });
  const signStringOut = h('pre', { class: 'code code--block sign-string', text: '—' });

  revealButton.addEventListener('click', () => {
    const revealing = secretInput.type === 'password';
    secretInput.type = revealing ? 'text' : 'password';
    revealButton.textContent = revealing ? '隐藏' : '显示';
  });

  const syncInputs = () => onCredentialsInput?.(values());
  tokenInput.addEventListener('input', syncInputs);
  appKeyInput.addEventListener('input', syncInputs);
  secretInput.addEventListener('input', syncInputs);
  identitySelect.addEventListener('change', () => onIdentityChange?.(identitySelect.value));
  rememberInput.addEventListener('change', () => onRememberChange?.(rememberInput.checked));

  const mask = h('div', { class: 'drawer-mask' });
  const drawer = h(
    'aside',
    { class: 'drawer', 'aria-hidden': 'true', 'aria-label': '凭据与签名', 'data-testid': 'jos-drawer' },
    h(
      'div',
      { class: 'drawer__head' },
      h(
        'div',
        {},
        h('h2', { text: '凭据与签名' }),
        h('p', { text: '只在本机计算，AppSecret 不会随请求发出；勾选记住时由系统 DPAPI 加密落盘。' })
      ),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: () => close() }, icon('close', 17))
    ),
    h(
      'div',
      { class: 'drawer__body' },
      h(
        'section',
        { class: 'drawer__section' },
        h('div', { class: 'section-label', text: '凭据' }),
        h('div', { class: 'field' }, h('label', { class: 'field__label', text: 'X-JOS-Access-Token' }), tokenInput),
        h('div', { class: 'field' }, h('label', { class: 'field__label', text: 'X-JOS-App-Key' }), appKeyInput),
        h(
          'div',
          { class: 'field' },
          h(
            'label',
            { class: 'field__label' },
            h('span', { text: 'X-JOS-App-Secret' }),
            h('em', { text: '仅本地参与签名' })
          ),
          h('div', { class: 'field__row' }, secretInput, revealButton)
        ),
        h(
          'div',
          { class: 'field' },
          h(
            'label',
            { class: 'field__label' },
            h('span', { text: '请求身份' }),
            h('em', { text: 'X-JOS-Request-Identity' })
          ),
          identitySelect,
          h('p', { class: 'field__hint', text: '决定返回哪个维度的数据；该请求头不参与签名。' })
        ),
        h(
          'div',
          { class: 'drawer__footer' },
          h('label', { class: 'checkbox' }, rememberInput, h('span', { text: '记住到本机' })),
          h(
            'div',
            {},
            h('button', {
              class: 'btn btn--sm btn--ghost',
              type: 'button',
              onclick: () => onClearCredentials?.(),
              text: '清除本机凭据'
            }),
            h('button', {
              class: 'btn btn--sm btn--ghost',
              type: 'button',
              onclick: () => onOpenSettings?.(),
              text: '数据设置'
            })
          )
        )
      ),
      h(
        'section',
        { class: 'drawer__section' },
        h(
          'div',
          { class: 'section-label' },
          h('span', { text: '请求头' }),
          h('button', {
            class: 'btn btn--sm btn--ghost',
            type: 'button',
            style: { marginLeft: 'auto' },
            onclick: () => copyText(getHeadersText?.() || '', '请求头已复制'),
            text: '复制全部'
          })
        ),
        headersTable,
        h('p', { class: 'field__hint', style: { marginTop: '10px' }, text: '发送时真实携带的 9 个请求头；X-JOS-Sign-Method 不参与签名。' })
      ),
      h(
        'section',
        { class: 'drawer__section' },
        h(
          'div',
          { class: 'section-label' },
          h('span', { text: '签名' }),
          h('button', {
            class: 'btn btn--sm btn--ghost',
            type: 'button',
            style: { marginLeft: 'auto' },
            onclick: () => copyText(getSignText?.() || '', '签名已复制'),
            text: '复制签名'
          })
        ),
        h('div', { class: 'sign-row' }, h('span', { text: '时间戳' }), timestampOut),
        h('div', { class: 'sign-row' }, h('span', { text: 'MD5' }), signOut),
        h('details', { style: { marginTop: '10px' } }, h('summary', { text: '拼接原文' }), signStringOut),
        h('p', {
          class: 'field__hint',
          style: { marginTop: '10px' },
          text: '每次发送都会重新生成时间戳与签名。网关验签前会剥掉报文中的 \\r \\n（空格、缩进保留），工具已按该口径计算。'
        })
      )
    )
  );

  document.body.append(mask, drawer);

  let isOpen = false;

  function values() {
    return {
      token: tokenInput.value.trim(),
      appKey: appKeyInput.value.trim(),
      secret: secretInput.value.trim(),
      identity: identitySelect.value,
      remember: rememberInput.checked
    };
  }

  function open(message) {
    isOpen = true;
    drawer.classList.add('is-open');
    mask.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    if (message) toast(message, { tone: 'warning' });
    setTimeout(() => {
      if (!tokenInput.value) tokenInput.focus();
      else if (!appKeyInput.value) appKeyInput.focus();
      else if (!secretInput.value) secretInput.focus();
    }, 120);
  }

  function close() {
    isOpen = false;
    drawer.classList.remove('is-open');
    mask.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
  }

  mask.addEventListener('click', close);
  document.addEventListener('keydown', onKeyDown);
  function onKeyDown(event) {
    if (event.key === 'Escape' && isOpen) close();
  }

  function setCredentials(credentials) {
    tokenInput.value = credentials?.token || '';
    appKeyInput.value = credentials?.appKey || '';
    secretInput.value = credentials?.secret || '';
    identitySelect.value = credentials?.identity || state.identity || 'vender';
    rememberInput.checked = credentials?.remember !== false;
  }

  function setIdentity(value) {
    identitySelect.value = value;
  }

  function setRemember(value) {
    rememberInput.checked = Boolean(value);
  }

  function setHeaders(headers) {
    clear(headersTable);
    const body = h('tbody');
    for (const [key, value] of Object.entries(headers || {})) {
      body.appendChild(
        h(
          'tr',
          {},
          h('th', { text: key }),
          h('td', { text: value || '（空）' })
        )
      );
    }
    headersTable.appendChild(body);
  }

  function setSignature({ timestamp, sign, signString }) {
    timestampOut.textContent = timestamp || '—';
    signOut.textContent = sign || '—';
    signStringOut.textContent = signString || '—';
  }

  function destroy() {
    document.removeEventListener('keydown', onKeyDown);
    mask.remove();
    drawer.remove();
  }

  return {
    open,
    close,
    values,
    setCredentials,
    setIdentity,
    setRemember,
    setHeaders,
    setSignature,
    destroy,
    isOpen: () => isOpen
  };
}
