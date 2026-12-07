import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { store } from '../../core/store.js';
import { toast } from '../../core/toast.js';
import { confirmDialog } from '../../core/modal.js';
import { copyText } from '../../core/clipboard.js';
import { byteLength, escapeHtml, formatBytes, formatMs, debounce } from '../../core/format.js';
import { highlightJson } from '../../core/json.js';
import { APIS, DOMAINS, METHODS, getApi } from './apis.js';
import { buildHeaders, effectiveBody, signRequest } from './signing.js';
import { sendRequest, parseErrorList, headerValue, headerEntries, statusTone } from './transport.js';
import { createCredentialsDrawer } from './drawer.js';
import { createHistoryDialog } from './history.js';

const BIG_RESPONSE = 200 * 1024;

function currentUrl(state) {
  const domain = DOMAINS[state.domain] || DOMAINS.prod;
  const suffix = String(state.suffix || '').trim().replace(/^\/+/, '');
  return suffix ? `${domain.url}/${suffix}` : domain.url;
}

function toCurl({ method, url, headers, body }) {
  const quote = (value) => String(value).replace(/'/g, `'\\''`);
  const lines = [`curl --location --request ${method} '${quote(url)}' \\`];
  for (const [key, value] of Object.entries(headers || {})) {
    lines.push(`  --header '${quote(key)}: ${quote(value)}' \\`);
  }
  if (body) lines.push(`  --data '${quote(body)}'`);
  return lines.join('\n').replace(/ \\\n\s*$/, '');
}

export function mountJosTester(container, ctx) {
  const saved = store.settings.jos || {};
  const savedCredentials = store.credentials || {};

  const state = {
    apiId: getApi(saved.api).id,
    domain: DOMAINS[saved.domain] ? saved.domain : 'prod',
    identity: ['vender', 'supplier', 'userPin'].includes(saved.identity) ? saved.identity : 'vender',
    remember: saved.remember !== false,
    drafts: { ...(saved.drafts || {}) },
    method: 'POST',
    suffix: '',
    body: '',
    token: savedCredentials.token || '',
    appKey: savedCredentials.appKey || '',
    secret: savedCredentials.secret || '',
    lastSent: null,
    rawResponse: '',
    responseHeaders: {},
    responseTab: 'body',
    view: 'empty',
    bigExpanded: false,
    sending: false,
    hasResponse: false
  };

  /* ---------------- 布局 ---------------- */
  const apiSelect = h(
    'select',
    { class: 'select jos-urlbar__api', title: '接口', 'data-testid': 'jos-api' },
    ...APIS.map((api) => h('option', { value: api.id, text: api.name }))
  );
  const methodSelect = h(
    'select',
    { class: 'select jos-urlbar__method', title: '请求方法', 'data-testid': 'jos-method' },
    ...METHODS.map((method) => h('option', { value: method, text: method }))
  );
  const domainSelect = h(
    'select',
    { class: 'select jos-urlbar__domain', title: '域名', 'data-testid': 'jos-domain' },
    ...Object.values(DOMAINS).map((domain) =>
      h('option', { value: domain.id, text: `${domain.label} · ${new URL(domain.url).host}` })
    )
  );
  const suffixInput = h('input', {
    class: 'input jos-urlbar__suffix',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: 'sp-order/v0/waybills',
    'data-testid': 'jos-suffix'
  });

  const fullUrlNode = h('code', { class: 'jos-urlpreview__url' });
  const apiHintNode = h('span', { class: 'jos-urlpreview__hint' });
  const identityBadge = h('span', { class: 'badge badge--jd', text: state.identity });

  const sendSpinner = h('span', { class: 'spinner', hidden: true });
  const sendIcon = icon('send', 15);
  const sendLabel = h('span', { text: '发送' });
  const sendButton = h('button', { class: 'btn btn--primary jos-send', type: 'button', 'data-testid': 'jos-send' }, sendSpinner, sendIcon, sendLabel);
  const curlButton = h('button', { class: 'btn', type: 'button', title: '按当前参数生成 cURL' }, icon('terminal', 15), h('span', { text: 'cURL' }));

  const bodyInput = h('textarea', { class: 'jos-editor', spellcheck: 'false', 'data-testid': 'jos-body', placeholder: '{\n  "waybillDTO": { ... }\n}' });
  const bodyMeta = h('span', { class: 'panel__meta' });

  const statusPill = h('span', { class: 'pill pill--muted', text: '未发送', 'data-testid': 'jos-status' });
  const staleTag = h('span', { class: 'pill pill--muted', text: '上一条请求的响应', hidden: true });
  const responseMeta = h('span', { class: 'panel__meta' });
  const bodyTab = h('button', { class: 'tabs__btn is-active', type: 'button', text: '响应体' });
  const headersTab = h('button', { class: 'tabs__btn', type: 'button', text: '响应头' });
  const responseBody = h('pre', { class: 'code jos-response' });
  const responseHeadersPre = h('pre', { class: 'code jos-response jos-response--headers', hidden: true });
  const bigResponse = h('div', { class: 'big-response', hidden: true });
  const errorStrip = h('div', { class: 'jos-errors', hidden: true });
  const responseEmpty = h(
    'div',
    { class: 'empty jos-response-empty' },
    h('span', { class: 'empty__icon' }, icon('terminal', 20)),
    h('strong', { text: '还没有发送过请求' }),
    h('span', { text: '填好凭据与报文后点击发送，响应会显示在这里。' })
  );

  const requestPanel = h(
    'section',
    { class: 'panel jos-panel' },
    h(
      'header',
      { class: 'panel__head' },
      h('span', { class: 'panel__title', text: '请求报文' }),
      bodyMeta,
      h('span', { class: 'panel__spacer' }),
      h('button', { class: 'btn btn--sm btn--ghost', type: 'button', onclick: handleSample, text: '示例' }),
      h('button', { class: 'btn btn--sm btn--ghost', type: 'button', onclick: handleFormat, text: '格式化' }),
      h('button', { class: 'btn btn--sm btn--ghost', type: 'button', onclick: handleClear, text: '清空' }),
      h('button', { class: 'btn btn--sm btn--ghost', type: 'button', onclick: () => copyText(state.body, '请求报文已复制'), text: '复制' })
    ),
    h('div', { class: 'panel__body' }, bodyInput)
  );

  const responsePanel = h(
    'section',
    { class: 'panel jos-panel' },
    h(
      'header',
      { class: 'panel__head jos-response__head' },
      h('span', { class: 'panel__title', text: '响应' }),
      statusPill,
      staleTag,
      responseMeta,
      h('span', { class: 'panel__spacer' }),
      h('div', { class: 'tabs' }, bodyTab, headersTab),
      h(
        'button',
        {
          class: 'btn btn--sm btn--ghost',
          type: 'button',
          title: '复制响应',
          'aria-label': '复制响应',
          onclick: () => copyText(state.rawResponse, '响应已复制')
        },
        icon('copy', 14)
      ),
      h(
        'button',
        {
          class: 'btn btn--sm btn--ghost',
          type: 'button',
          title: '保存响应',
          'aria-label': '保存响应',
          onclick: downloadResponse
        },
        icon('download', 14)
      )
    ),
    errorStrip,
    h('div', { class: 'panel__body' }, responseBody, responseHeadersPre, responseEmpty, bigResponse)
  );

  const page = h(
    'div',
    { class: 'jos-page' },
    h(
      'header',
      { class: 'jos-head' },
      h(
        'div',
        { class: 'jos-head__main' },
        h('span', { class: 'jos-head__icon' }, icon('zap', 20)),
        h(
          'div',
          { class: 'jos-head__titles' },
          h('h1', { text: '京东无界接口' }),
          h('p', { text: 'JOS / SP-API · 时间戳与 MD5 签名自动生成，请求由主进程直连网关' })
        )
      ),
      h(
        'div',
        { class: 'jos-head__actions' },
        h(
          'button',
          { class: 'btn btn--sm', type: 'button', onclick: () => historyDialog.open(store.history) },
          icon('history', 14),
          h('span', { text: '历史' })
        ),
        h(
          'button',
          { class: 'btn btn--sm', type: 'button', 'data-testid': 'jos-open-credentials', onclick: () => openCredentials() },
          icon('key', 14),
          h('span', { text: '凭据与签名' }),
          identityBadge
        )
      )
    ),
    h(
      'div',
      { class: 'banner banner--warn jos-banner' },
      icon('alert', 14),
      h('span', {}, h('strong', { text: '真实环境：' }), '完整报文发送即真实下单/取号，会产生真实运单与费用。')
    ),
    h(
      'div',
      { class: 'jos-urlbar' },
      apiSelect,
      methodSelect,
      h('div', { class: 'jos-urlcompose' }, domainSelect, suffixInput),
      sendButton,
      curlButton
    ),
    h(
      'div',
      { class: 'jos-urlpreview' },
      h('span', { class: 'jos-urlpreview__label', text: '完整地址' }),
      fullUrlNode,
      h('span', { class: 'jos-urlpreview__spacer' }),
      apiHintNode
    ),
    h('div', { class: 'jos-split' }, requestPanel, responsePanel)
  );

  container.appendChild(page);

  /* ---------------- 抽屉 / 历史 ---------------- */
  const drawer = createCredentialsDrawer({
    state,
    onCredentialsInput(values) {
      state.token = values.token;
      state.appKey = values.appKey;
      state.secret = values.secret;
      previewSoon();
      if (state.remember) persistCredentialsSoon();
    },
    onIdentityChange(identity) {
      state.identity = identity;
      identityBadge.textContent = identity;
      persistJos();
      previewSoon();
    },
    onRememberChange(remember) {
      state.remember = remember;
      persistJos();
      if (remember) {
        persistCredentialsSoon();
        toast('已开启记住，凭据将加密保存在本机', { tone: 'success' });
      } else {
        store.clearCredentials().catch(() => {});
        toast('已关闭记住，本机存储的凭据已删除', { tone: 'info' });
      }
    },
    onClearCredentials: handleClearCredentials,
    onOpenSettings() {
      drawer.close();
      ctx.router.go('settings');
    },
    getHeadersText() {
      const { headers } = computeSignature();
      return Object.entries(headers)
        .map(([key, value]) => `${key}: ${value}`)
        .join('\n');
    },
    getSignText() {
      return computeSignature().signed.sign;
    }
  });

  const historyDialog = createHistoryDialog({
    onRestore: restoreHistory,
    onClear: clearHistory
  });

  /* ---------------- 状态 & 事件 ---------------- */
  function currentParams() {
    return {
      token: state.token,
      appKey: state.appKey,
      secret: state.secret,
      identity: state.identity,
      method: state.method,
      body: state.body
    };
  }

  function computeSignature() {
    const params = currentParams();
    const signed = signRequest(params, Date.now());
    const headers = buildHeaders(
      { token: params.token, appKey: params.appKey, identity: params.identity, body: signed.body },
      signed.timestamp,
      signed.sign
    );
    return { signed, headers };
  }

  function renderSignature(signed, headers) {
    drawer.setHeaders(headers);
    drawer.setSignature(signed);
    drawer.setIdentity(state.identity);
  }

  function preview() {
    const { signed, headers } = computeSignature();
    renderSignature(signed, headers);
    identityBadge.textContent = state.identity;
    fullUrlNode.textContent = currentUrl(state);
    apiHintNode.textContent = getApi(state.apiId).hint;
    updateBodyMeta();
    updateStale();
  }
  const previewSoon = debounce(preview, 80);

  function updateBodyMeta() {
    if (state.method === 'GET' || state.method === 'HEAD') {
      bodyMeta.textContent = `${state.method} 无请求体`;
      return;
    }
    if (!state.body) {
      bodyMeta.textContent = '空';
      return;
    }
    const effective = effectiveBody(state.body);
    const removed = state.body.length - effective.length;
    bodyMeta.textContent =
      `${state.body.length} 字 · ${formatBytes(byteLength(state.body))}` + (removed ? ` · 去${removed}换行` : '');
  }

  function updateStale() {
    if (!state.lastSent) {
      staleTag.hidden = true;
      return;
    }
    const changed =
      state.lastSent.url !== currentUrl(state) ||
      state.lastSent.method !== state.method ||
      state.lastSent.body !== (state.method === 'GET' ? '' : effectiveBody(state.body));
    staleTag.hidden = !changed;
  }

  function syncMethodUi() {
    const noBody = state.method === 'GET' || state.method === 'HEAD';
    bodyInput.disabled = noBody;
    bodyInput.placeholder = noBody ? 'GET 请求不发送请求体（签名串也不含 body）' : '{\n  "waybillDTO": { ... }\n}';
    updateBodyMeta();
  }

  function loadDraftIntoFields() {
    const api = getApi(state.apiId);
    const draft = state.drafts[state.apiId];
    state.method = draft?.method || api.method;
    state.suffix = draft?.suffix ?? api.suffix;
    state.body = draft?.body ?? '';
    apiSelect.value = state.apiId;
    methodSelect.value = state.method;
    suffixInput.value = state.suffix;
    bodyInput.value = state.body;
    syncMethodUi();
  }

  function saveDraft() {
    state.drafts[state.apiId] = {
      method: state.method,
      suffix: state.suffix,
      body: state.body
    };
  }

  function persistJos() {
    store.setSettings({
      jos: {
        api: state.apiId,
        domain: state.domain,
        identity: state.identity,
        remember: state.remember,
        drafts: state.drafts
      }
    });
  }
  const persistJosSoon = debounce(persistJos, 300);

  function persistCredentials() {
    if (!state.remember) return;
    store
      .saveCredentials({
        token: state.token,
        appKey: state.appKey,
        secret: state.secret,
        remember: true
      })
      .catch((error) => console.error('[jos] 保存凭据失败', error));
  }
  const persistCredentialsSoon = debounce(persistCredentials, 500);

  function setSendingUi(sending) {
    sendButton.disabled = sending;
    sendSpinner.hidden = !sending;
    sendIcon.hidden = sending;
    sendLabel.textContent = sending ? '发送中' : '发送';
  }

  /* ---------------- 交互 ---------------- */
  apiSelect.addEventListener('change', () => {
    saveDraft();
    state.apiId = apiSelect.value;
    loadDraftIntoFields();
    persistJos();
    preview();
  });

  methodSelect.addEventListener('change', () => {
    state.method = methodSelect.value;
    syncMethodUi();
    saveDraft();
    persistJosSoon();
    previewSoon();
  });

  domainSelect.addEventListener('change', () => {
    state.domain = domainSelect.value;
    persistJosSoon();
    previewSoon();
  });

  suffixInput.addEventListener('input', () => {
    state.suffix = suffixInput.value;
    saveDraft();
    persistJosSoon();
    previewSoon();
  });

  bodyInput.addEventListener('input', () => {
    state.body = bodyInput.value;
    saveDraft();
    persistJosSoon();
    previewSoon();
  });

  bodyInput.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      send();
    }
  });

  sendButton.addEventListener('click', send);
  curlButton.addEventListener('click', handleCopyCurl);

  bodyTab.addEventListener('click', () => switchTab('body'));
  headersTab.addEventListener('click', () => switchTab('headers'));

  function handleSample() {
    const api = getApi(state.apiId);
    state.body = api.sample;
    bodyInput.value = api.sample;
    bodyInput.disabled = false;
    if (state.method === 'GET' || state.method === 'HEAD') {
      state.method = 'POST';
      methodSelect.value = 'POST';
      syncMethodUi();
    }
    saveDraft();
    persistJosSoon();
    preview();
    toast(`已填充「${api.name}」示例报文`, { tone: 'success' });
  }

  function handleFormat() {
    try {
      state.body = JSON.stringify(JSON.parse(state.body), null, 2);
      bodyInput.value = state.body;
      saveDraft();
      persistJosSoon();
      preview();
      toast('已格式化 JSON', { tone: 'success' });
    } catch {
      toast('JSON 格式有误，无法格式化', { tone: 'error' });
    }
  }

  function handleClear() {
    state.body = '';
    bodyInput.value = '';
    saveDraft();
    persistJosSoon();
    preview();
  }

  function openCredentials() {
    drawer.setCredentials({
      token: state.token,
      appKey: state.appKey,
      secret: state.secret,
      identity: state.identity,
      remember: state.remember
    });
    drawer.open();
  }

  async function handleClearCredentials() {
    const confirmed = await confirmDialog({
      title: '清除本机凭据？',
      description: '将删除本机保存的 Token、AppKey 与 AppSecret；当前页面中的输入不受影响。',
      confirmText: '清除',
      danger: true
    });
    if (!confirmed) return;
    await store.clearCredentials();
    drawer.setCredentials({ token: '', appKey: '', secret: '', identity: state.identity, remember: state.remember });
    state.token = '';
    state.appKey = '';
    state.secret = '';
    preview();
    toast('本机凭据已清除', { tone: 'success' });
  }

  function renderErrors(errors) {
    clear(errorStrip);
    if (!errors.length) {
      errorStrip.hidden = true;
      return;
    }
    errorStrip.hidden = false;
    for (const error of errors.slice(0, 4)) {
      errorStrip.appendChild(
        h(
          'span',
          { class: 'error-chip' },
          error.code ? h('code', { text: String(error.code) }) : null,
          h('span', { text: error.message || error.details || '未知错误' })
        )
      );
    }
  }

  function renderResponseHeaders(headers) {
    const entries = headerEntries(headers);
    responseHeadersPre.textContent = entries.length
      ? entries.map(([key, value]) => `${key}: ${value}`).join('\n')
      : '（网关未返回响应头）';
  }

  function syncResponseVisibility() {
    const showBody = state.responseTab === 'body';
    responseEmpty.hidden = state.view !== 'empty' || !showBody;
    responseBody.hidden = !(showBody && ['body', 'error', 'loading'].includes(state.view));
    bigResponse.hidden = !(showBody && state.view === 'big');
    responseHeadersPre.hidden = showBody;
  }

  function switchTab(tab) {
    state.responseTab = tab;
    bodyTab.classList.toggle('is-active', tab === 'body');
    headersTab.classList.toggle('is-active', tab === 'headers');
    syncResponseVisibility();
  }

  function renderBigResponse(pretty, size) {
    clear(bigResponse);
    bigResponse.append(
      h('span', { class: 'big-response__icon' }, icon('database', 24)),
      h('strong', { text: `响应较大：${formatBytes(size)}` }),
      h('p', { text: '密文面单通常就是这种体积。展开全文会完整渲染 JSON，可能占用较多内存。' }),
      h(
        'div',
        { class: 'big-response__actions' },
        h('button', {
          class: 'btn btn--sm btn--primary',
          type: 'button',
          onclick: () => {
            state.bigExpanded = true;
            state.view = 'body';
            responseBody.innerHTML = highlightJson(pretty);
            responseBody.scrollTop = 0;
            syncResponseVisibility();
          },
          text: '展开全文'
        }),
        h('button', { class: 'btn btn--sm', type: 'button', onclick: downloadResponse, text: '保存 JSON' })
      )
    );
  }

  function renderResponse(pretty, size) {
    responseBody.classList.remove('is-error');
    if (size > BIG_RESPONSE && !state.bigExpanded) {
      state.view = 'big';
      renderBigResponse(pretty, size);
    } else {
      state.view = 'body';
      responseBody.innerHTML = highlightJson(pretty);
      responseBody.scrollTop = 0;
    }
    syncResponseVisibility();
  }

  /* ---------------- 发送 ---------------- */
  async function send() {
    if (state.sending) return;
    saveDraft();
    persistJos();

    if (!state.token) return drawer.open('请先填写 X-JOS-Access-Token');
    if (!state.appKey) return drawer.open('请先填写 X-JOS-App-Key');
    if (!state.secret) return drawer.open('请先填写 X-JOS-App-Secret');
    if (!state.suffix.trim()) return toast('请填写接口后缀', { tone: 'warning' });

    const api = getApi(state.apiId);
    const url = currentUrl(state);
    const signed = signRequest(currentParams(), Date.now());
    const headers = buildHeaders(
      { token: state.token, appKey: state.appKey, identity: state.identity, body: signed.body },
      signed.timestamp,
      signed.sign
    );

    renderSignature(signed, headers);
    state.lastSent = { url, method: state.method, body: signed.body };
    staleTag.hidden = true;
    closeBigResponse();

    state.sending = true;
    setSendingUi(true);
    state.hasResponse = false;
    state.responseTab = 'body';
    bodyTab.classList.add('is-active');
    headersTab.classList.remove('is-active');
    state.view = 'loading';
    responseBody.textContent = '请求中…';
    responseBody.classList.remove('is-error');
    responseMeta.textContent = '';
    statusPill.className = 'pill pill--muted';
    statusPill.textContent = '请求中';
    renderErrors([]);
    syncResponseVisibility();

    if (state.remember) persistCredentials();

    try {
      const response = await sendRequest({
        url,
        method: state.method,
        headers,
        body: signed.body
      });

      const text = response.body || '';
      const size = byteLength(text);
      state.rawResponse = text;
      state.responseHeaders = response.headers || {};
      state.hasResponse = true;
      state.bigExpanded = false;

      const tone = statusTone(response.status);
      statusPill.className = `pill pill--${tone}`;
      statusPill.textContent = String(response.status);

      const requestId = headerValue(response.headers, ['x-jos-request-id', 'x-jd-request-id', 'x-request-id']);
      responseMeta.textContent = [
        formatMs(response.ms),
        formatBytes(size),
        requestId ? `requestId ${requestId}` : ''
      ]
        .filter(Boolean)
        .join(' · ');

      const errors = parseErrorList(text);
      renderErrors(errors);
      renderResponseHeaders(state.responseHeaders);

      let pretty = text;
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        /* 非 JSON 原样展示 */
      }
      renderResponse(pretty, size);

      void store.addHistory({
        apiId: state.apiId,
        apiName: api.name,
        method: state.method,
        url,
        status: response.status,
        ok: response.status >= 200 && response.status < 300,
        ms: response.ms,
        size,
        body: signed.body,
        error: errors[0]?.message || ''
      });
    } catch (error) {
      const message = error?.message || String(error);
      state.rawResponse = '';
      state.hasResponse = false;
      state.view = 'error';
      state.responseTab = 'body';
      statusPill.className = 'pill pill--err';
      statusPill.textContent = '失败';
      responseMeta.textContent = '';
      renderErrors([]);
      responseHeadersPre.textContent = '';
      responseBody.hidden = false;
      responseBody.classList.add('is-error');
      responseBody.innerHTML = `<span class="response-error">${escapeHtml('发送失败：' + message)}</span>`;
      syncResponseVisibility();
      toast('请求失败：' + message, { tone: 'error', duration: 3600 });

      void store.addHistory({
        apiId: state.apiId,
        apiName: api.name,
        method: state.method,
        url,
        status: 0,
        ok: false,
        ms: 0,
        size: 0,
        body: signed.body,
        error: message
      });
    } finally {
      state.sending = false;
      setSendingUi(false);
    }
  }

  function closeBigResponse() {
    state.bigExpanded = false;
    clear(bigResponse);
    bigResponse.hidden = true;
  }

  async function downloadResponse() {
    if (!state.rawResponse) {
      toast('还没有响应可保存', { tone: 'warning' });
      return;
    }
    try {
      const result = await window.toolbox.file.saveText({
        title: '保存响应 JSON',
        defaultName: `${state.apiId}-${Date.now()}.json`,
        content: state.rawResponse,
        filters: [
          { name: 'JSON', extensions: ['json'] },
          { name: '文本', extensions: ['txt'] },
          { name: '全部文件', extensions: ['*'] }
        ]
      });
      if (result.saved) toast('响应已保存', { tone: 'success' });
    } catch (error) {
      toast('保存失败：' + error.message, { tone: 'error' });
    }
  }

  async function handleCopyCurl() {
    const signed = signRequest(currentParams(), Date.now());
    const headers = buildHeaders(
      { token: state.token, appKey: state.appKey, identity: state.identity, body: signed.body },
      signed.timestamp,
      signed.sign
    );
    await copyText(
      toCurl({ method: state.method, url: currentUrl(state), headers, body: signed.body }),
      'cURL 已复制'
    );
  }

  function restoreHistory(entry) {
    const api = APIS.find((item) => item.id === entry.apiId);
    if (!api) {
      toast('该接口已不在接口列表中', { tone: 'warning' });
      return;
    }
    saveDraft();
    state.apiId = api.id;
    apiSelect.value = api.id;
    state.method = entry.method || api.method;
    state.body = entry.body ?? '';
    const domain = Object.values(DOMAINS).find((item) => String(entry.url || '').startsWith(item.url));
    if (domain) {
      state.domain = domain.id;
      domainSelect.value = domain.id;
      state.suffix = String(entry.url).slice(domain.url.length).replace(/^\/+/, '');
    }
    state.drafts[state.apiId] = { method: state.method, suffix: state.suffix, body: state.body };
    methodSelect.value = state.method;
    suffixInput.value = state.suffix;
    bodyInput.value = state.body;
    syncMethodUi();
    preview();
    persistJos();
    toast('已回填历史请求', { tone: 'success' });
  }

  async function clearHistory() {
    const confirmed = await confirmDialog({
      title: '清空请求历史？',
      description: '会删除本机保存的最近 20 条请求记录（含报文草稿）。此操作不可撤销。',
      confirmText: '清空',
      danger: true
    });
    if (!confirmed) return;
    await store.clearHistory();
    historyDialog.close();
    toast('请求历史已清空', { tone: 'success' });
  }

  /* ---------------- 初始化 ---------------- */
  apiSelect.value = state.apiId;
  domainSelect.value = state.domain;
  loadDraftIntoFields();
  drawer.setCredentials({
    token: state.token,
    appKey: state.appKey,
    secret: state.secret,
    identity: state.identity,
    remember: state.remember
  });
  drawer.setIdentity(state.identity);
  drawer.setRemember(state.remember);
  syncResponseVisibility();
  preview();

  // 冒烟测试/截图用：直接渲染一条固定响应，避免依赖真实网关与凭据。
  if (new URLSearchParams(location.search).has('smoke')) {
    page.__renderDemoResponse = ({ status = 400, body, headers = {}, ms = 128 }) => {
      const text = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
      state.rawResponse = text;
      state.responseHeaders = headers;
      state.hasResponse = true;
      state.responseTab = 'body';
      state.bigExpanded = false;
      const tone = statusTone(status);
      statusPill.className = `pill pill--${tone}`;
      statusPill.textContent = String(status);
      responseMeta.textContent = `${formatMs(ms)} · ${formatBytes(byteLength(text))}`;
      renderErrors(parseErrorList(text));
      renderResponseHeaders(headers);
      let pretty = text;
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        /* 原样展示 */
      }
      renderResponse(pretty, byteLength(text));
      switchTab('body');
    };
  }

  return () => {
    previewSoon.cancel();
    persistJosSoon.cancel();
    persistCredentialsSoon.cancel();
    saveDraft();
    persistJos();
    if (state.remember) persistCredentials();
    drawer.destroy();
    historyDialog.destroy();
  };
}
