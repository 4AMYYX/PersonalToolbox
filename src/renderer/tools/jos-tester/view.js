import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { store } from '../../core/store.js';
import { toast } from '../../core/toast.js';
import { confirmDialog } from '../../core/modal.js';
import { copyText } from '../../core/clipboard.js';
import { byteLength, escapeHtml, formatBytes, formatMs, debounce } from '../../core/format.js';
import { highlightJson } from '../../core/json.js';
import { renderJsonTree } from '../../core/json-tree.js';
import { APIS, DOMAINS, METHODS } from './apis.js';
import { effectiveBody } from './signing.js';
import { parseQueryRows, buildUrlWithQuery, stripUrlQuery } from './query-params.js';
import { buildRequestSnapshot } from './request-builder.js';
import { sendRequest, parseErrorList, headerEntries, statusTone } from './transport.js';
import { createRequestDetailsDrawer } from './drawer.js';
import { createRequestParametersPanel } from './request-parameters.js';
import { createAuthorizationHistoryDialog } from './authorization-history.js';
import { createHistoryDialog } from './history.js';
import { getParameterSession, saveHeaderSession, saveQuerySession } from './session.js';

const BIG_RESPONSE = 200 * 1024;
const TIMESTAMP_FORMAT_ERROR = 'X-JOS-Timestamp 必须是 13 位毫秒时间戳（仅数字）';

function isValidTimestamp(value) {
  return /^\d{13}$/.test(String(value ?? ''));
}

function hasNoRequestBody(method) {
  return ['GET', 'HEAD', 'TRACE'].includes(method);
}

function currentUrlBase(state) {
  if (state.requestUrl) {
    try {
      const parsed = new URL(state.requestUrl);
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    } catch {
      return state.requestUrl;
    }
  }
  const domain = DOMAINS[state.domain] || DOMAINS.pre;
  const suffix = String(state.suffix || '').trim().replace(/^\/+/, '');
  if (!suffix) return domain.url;
  return suffix.startsWith('?') ? `${domain.url}${suffix}` : `${domain.url}/${suffix}`;
}

function currentUrl(state) {
  try {
    return buildUrlWithQuery(currentUrlBase(state), state.queryRows || []);
  } catch {
    return currentUrlBase(state);
  }
}

function parseRequestAddress(value) {
  const source = String(value ?? '').trim();
  if (!source) throw new Error('请输入请求地址');

  let parsed;
  try {
    parsed = new URL(source);
  } catch {
    throw new Error('请输入完整的 HTTPS 请求地址');
  }
  if (parsed.protocol !== 'https:') throw new Error('请求地址必须使用 HTTPS');
  if (parsed.username || parsed.password) throw new Error('请求地址不能包含用户名或密码');
  if (parsed.hash) throw new Error('请求地址不能包含 # 片段');

  for (const domain of Object.values(DOMAINS)) {
    const base = new URL(domain.url);
    const basePath = base.pathname.replace(/\/+$/, '');
    const inBasePath = parsed.pathname === basePath || parsed.pathname.startsWith(`${basePath}/`);
    if (parsed.origin !== base.origin || !inBasePath) continue;

    const pathSuffix = parsed.pathname.slice(basePath.length).replace(/^\/+/, '');
    return { domain: domain.id, suffix: pathSuffix, queryRows: parseQueryRows(parsed.search) };
  }

  throw new Error('请求地址需使用京东正式或预发网关的 /rest 路径');
}

function transformPayload(payload, mode) {
  const source = String(payload ?? '').trim();
  if (!source) throw new Error('报文为空');

  try {
    const json = JSON.parse(source);
    return {
      text: JSON.stringify(json, null, mode === 'format' ? 2 : 0),
      kind: 'JSON',
      data: json
    };
  } catch {
    if (!source.startsWith('<')) throw new Error('报文不是有效的 JSON 或 XML');
  }

  const documentNode = new DOMParser().parseFromString(source, 'application/xml');
  if (!documentNode.documentElement || documentNode.documentElement.localName === 'parsererror') {
    throw new Error('XML 格式有误，无法处理');
  }

  const serializer = new XMLSerializer();
  const isWhitespaceText = (node) =>
    (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) && !node.nodeValue.trim();

  const normalizeXmlNode = (node, depth) => {
    const children = Array.from(node.childNodes);
    const hasElementChildren = children.some((child) => child.nodeType === Node.ELEMENT_NODE);
    const hasTextContent = children.some(
      (child) =>
        (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) && child.nodeValue.trim()
    );

    if (hasElementChildren && !hasTextContent) {
      for (const child of children) {
        if (isWhitespaceText(child)) node.removeChild(child);
      }

      if (mode === 'format') {
        for (const child of Array.from(node.childNodes)) {
          normalizeXmlNode(child, depth + 1);
          node.insertBefore(documentNode.createTextNode(`\n${'  '.repeat(depth + 1)}`), child);
        }
        node.appendChild(documentNode.createTextNode(`\n${'  '.repeat(depth)}`));
      } else {
        for (const child of Array.from(node.childNodes)) normalizeXmlNode(child, depth + 1);
      }
      return;
    }

    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) normalizeXmlNode(child, depth + 1);
    }
  };

  normalizeXmlNode(documentNode.documentElement, 0);
  const topLevelNodes = Array.from(documentNode.childNodes).filter((node) => !isWhitespaceText(node));
  return {
    text: topLevelNodes.map((node) => serializer.serializeToString(node)).join(mode === 'format' ? '\n' : '').trim(),
    kind: 'XML'
  };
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

function showCurlDialog(command) {
  const overlay = h('div', { class: 'modal-overlay' });
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    overlay.classList.remove('is-open');
    setTimeout(() => overlay.remove(), 180);
  };
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    close();
  };

  const copyButton = h(
    'button',
    { class: 'btn btn--primary', type: 'button', onclick: () => copyText(command, 'cURL 命令已复制') },
    icon('copy', 14),
    h('span', { text: '复制命令' })
  );
  const card = h(
    'div',
    { class: 'modal-card modal-card--curl', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'cURL 命令' },
    h(
      'div',
      { class: 'modal-card__head' },
      h('h2', { text: 'cURL 命令' }),
      h('button', { class: 'icon-btn', type: 'button', title: '关闭', 'aria-label': '关闭', onclick: close }, icon('close', 16))
    ),
    h('p', { class: 'modal-card__desc', text: '以下命令基于最近一次发送请求的实际地址、请求头、参数和签名。' }),
    h('pre', { class: 'jos-curl-dialog__command', tabindex: '0', text: command }),
    h('div', { class: 'modal-card__actions' }, h('button', { class: 'btn btn--ghost', type: 'button', onclick: close, text: '关闭' }), copyButton)
  );

  overlay.appendChild(card);
  document.body.appendChild(overlay);
  document.addEventListener('keydown', onKeyDown);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  requestAnimationFrame(() => overlay.classList.add('is-open'));
  setTimeout(() => copyButton.focus(), 60);
}

export function mountJosTester(container, ctx) {
  const saved = store.settings.jos || {};
  const savedCredentials = store.credentials || {};
  const parameterSession = getParameterSession();
  const sessionIdentity = parameterSession.headers?.find((row) => row.kind === 'identity')?.value;
  const sessionTimestamp = parameterSession.headers?.find((row) => row.kind === 'timestamp')?.value;
  const savedDrafts = Object.fromEntries(Object.entries(saved.drafts || {}).map(([key, draft]) => [key, {
    method: draft?.method,
    suffix: String(draft?.suffix ?? '').split(/[?#]/, 1)[0],
    body: draft?.body
  }]));

  const state = {
    apiId: '',
    domain: saved.domainSelected === true && DOMAINS[saved.domain] ? saved.domain : 'pre',
    requestUrl: '',
    identity: ['vender', 'supplier', 'userPin'].includes(sessionIdentity)
      ? sessionIdentity
      : ['vender', 'supplier', 'userPin'].includes(saved.identity) ? saved.identity : 'vender',
    drafts: savedDrafts,
    headerPreferences: parameterSession.headers || [],
    headerRows: [],
    queryRows: [],
    timestampMode: parameterSession.timestampMode || (saved.timestampMode === 'manual' ? 'manual' : 'auto'),
    timestamp: (parameterSession.timestampMode || saved.timestampMode) === 'manual' && /^\d{13}$/.test(String(sessionTimestamp || saved.timestamp || ''))
      ? String(sessionTimestamp || saved.timestamp)
      : String(Date.now()),
    method: 'POST',
    suffix: '',
    body: '',
    token: parameterSession.headers?.find((row) => row.kind === 'token')?.value ?? savedCredentials.token ?? '',
    appKey: parameterSession.headers?.find((row) => row.kind === 'appKey')?.value ?? savedCredentials.appKey ?? '',
    secret: parameterSession.headers?.find((row) => row.kind === 'secret')?.value ?? savedCredentials.secret ?? '',
    lastSent: null,
    rawResponse: '',
    responseDisplayText: '',
    responseHeaders: {},
    responseTab: 'body',
    responseFormatted: false,
    responseJson: null,
    view: 'empty',
    bigExpanded: false,
    sending: false,
    hasResponse: false
  };

  /* ---------------- 布局 ---------------- */
  const apiSelect = h(
    'select',
    { class: 'select jos-urlbar__api', title: '接口', 'data-testid': 'jos-api' },
    h('option', { value: '', text: '' }),
    ...APIS.map((api) => h('option', { value: api.id, text: `${api.name}（${api.apiName}）` }))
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
    placeholder: '请输入请求后缀，例如 sp-order/v0/waybills',
    'data-testid': 'jos-suffix'
  });

  const requestAddressInput = h('input', {
    class: 'jos-urlcopy__field',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    autocapitalize: 'off',
    title: '请求地址',
    'aria-label': '请求地址',
    placeholder: '请输入完整 HTTPS 请求地址',
    'data-testid': 'jos-request-url'
  });
  const fullUrlControl = h(
    'div',
    { class: 'jos-urlcopy' },
    requestAddressInput
  );
  const sendSpinner = h('span', { class: 'spinner', hidden: true });
  const sendIcon = icon('send', 15);
  const sendLabel = h('span', { text: '发送' });
  const sendButton = h('button', { class: 'btn btn--primary jos-send', type: 'button', 'data-testid': 'jos-send' }, sendSpinner, sendIcon, sendLabel);
  const curlButton = h('button', { class: 'btn', type: 'button', title: '查看并复制最近一次发送请求的 cURL 命令', 'data-testid': 'jos-curl' }, icon('terminal', 15), h('span', { text: 'cURL' }));
  const apiLinkButton = h(
    'button',
    {
      class: 'btn jos-api-link',
      type: 'button',
      title: '请选择接口后打开对应的京东 API 文档',
      'aria-label': '打开当前所选接口的京东 API 文档',
      'data-testid': 'jos-api-link',
      disabled: true
    },
    icon('external', 14),
    h('span', { text: 'API 链接' })
  );

  const bodyInput = h('textarea', {
    class: 'jos-editor',
    spellcheck: 'false',
    'data-testid': 'jos-body',
    placeholder: '请选择接口，或手动填写通用请求报文'
  });
  const requestEmptyTitle = h('strong', { text: '先选择接口或编辑请求' });
  const requestEmptyHint = h('span', { text: '选择接口后可载入示例，也可以直接填写通用请求报文。' });
  const requestEmpty = h(
    'div',
    { class: 'empty jos-request-empty', 'aria-hidden': 'true' },
    h('span', { class: 'empty__icon' }, icon('terminal', 20)),
    requestEmptyTitle,
    requestEmptyHint
  );
  const statusPill = h('span', { class: 'pill pill--muted', text: '未发送', 'data-testid': 'jos-status' });
  const staleTag = h('span', { class: 'pill pill--muted', text: '上一条请求的响应', hidden: true });
  const responseMeta = h('span', { class: 'panel__meta' });
  const bodyTab = h('button', { class: 'tabs__btn is-active', type: 'button', text: '响应体' });
  const headersTab = h('button', { class: 'tabs__btn', type: 'button', text: '响应头' });
  const responseBody = h('pre', { class: 'code jos-response' });
  const responseTree = h('div', { class: 'json-tree-host jos-response-tree', hidden: true });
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
      h('span', { class: 'panel__title section-heading', text: '请求报文' }),
      h('span', { class: 'panel__spacer' }),
      h(
        'div',
        { class: 'jos-request-tools' },
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '示例', 'aria-label': '示例', onclick: handleSample }, icon('sample', 15)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '格式化 JSON/XML 报文', 'aria-label': '格式化报文', onclick: handleFormat }, icon('json-format', 15)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '压缩 JSON/XML 报文', 'aria-label': '压缩报文', onclick: handleCompress }, icon('compress', 15)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '清空', 'aria-label': '清空', onclick: handleClear }, icon('trash', 14)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '复制', 'aria-label': '复制', onclick: () => copyText(requestCopyText(), '请求报文已复制') }, icon('copy', 14))
      )
    ),
    h('div', { class: 'panel__body' }, bodyInput, requestEmpty)
  );

  const responsePanel = h(
    'section',
    { class: 'panel jos-panel' },
    h(
      'header',
      { class: 'panel__head jos-response__head' },
      h('span', { class: 'panel__title section-heading', text: '响应报文' }),
      statusPill,
      staleTag,
      responseMeta,
      h('span', { class: 'panel__spacer' }),
      h('div', { class: 'tabs' }, bodyTab, headersTab),
      h(
        'div',
        { class: 'jos-request-tools jos-response-tools' },
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '格式化响应 JSON/XML 报文', 'aria-label': '格式化响应报文', 'data-testid': 'jos-response-format', onclick: () => transformResponse('format') }, icon('json-format', 15)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '压缩响应 JSON/XML 报文', 'aria-label': '压缩响应报文', onclick: () => transformResponse('compress') }, icon('compress', 15))
      ),
      h(
        'button',
        {
          class: 'btn btn--sm btn--ghost',
          type: 'button',
          title: '复制响应',
          'aria-label': '复制响应',
          onclick: () => copyText(responseCopyText(), '响应已复制')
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
    h('div', { class: 'panel__body' }, responseBody, responseTree, responseHeadersPre, responseEmpty, bigResponse)
  );

  const initialDraft = state.drafts[state.apiId || '__general__'] || {};
  const parametersPanel = createRequestParametersPanel({
    headers: state.headerPreferences,
    query: parameterSession.queriesByApi[state.apiId || '__general__'] || initialDraft.queryRows || [],
    headerValues: {
      token: state.token,
      appKey: state.appKey,
      secret: state.secret,
      identity: state.identity,
      timestamp: state.timestamp,
      signature: ''
    },
    timestampMode: state.timestampMode,
    onHeadersChange(rows) {
      state.headerRows = rows;
      state.token = rows.find((row) => row.kind === 'token')?.value || '';
      state.appKey = rows.find((row) => row.kind === 'appKey')?.value || '';
      state.secret = rows.find((row) => row.kind === 'secret')?.value || '';
      state.timestamp = rows.find((row) => row.kind === 'timestamp')?.value || state.timestamp;
      state.identity = rows.find((row) => row.kind === 'identity')?.value || '';
      saveHeaderSession(rows, state.timestampMode);
      persistJosSoon();
      previewSoon();
    },
    onQueryChange(rows) {
      state.queryRows = rows;
      saveDraft();
      saveQuerySession(state.apiId, rows);
      previewSoon();
    },
    onTimestampModeChange(automatic) {
      state.timestampMode = automatic ? 'auto' : 'manual';
      if (automatic) {
        state.timestamp = String(Date.now());
        parametersPanel.setSystemValue('timestamp', state.timestamp);
      }
      saveHeaderSession(parametersPanel.getHeaderRows(), state.timestampMode);
      persistJosSoon();
      previewSoon();
    },
    onTimestampBlur(value, input) {
      const invalid = !isValidTimestamp(value);
      input.setAttribute('aria-invalid', invalid ? 'true' : 'false');
      if (invalid) toast(TIMESTAMP_FORMAT_ERROR, { tone: 'error' });
    },
    onSaveAuthorization: saveCurrentAuthorization,
    onShowAuthorizationHistory: showAuthorizationHistory
  });
  state.headerRows = parametersPanel.getHeaderRows();
  state.queryRows = parametersPanel.getQueryRows();

  const requestDetailsButton = h(
    'button',
    { class: 'btn btn--sm', type: 'button', 'data-testid': 'jos-open-credentials', onclick: () => openRequestDetails() },
    icon('key', 14),
    h('span', { text: '请求详情' })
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
        h('span', { class: 'jos-head__icon', 'aria-hidden': 'true' }, 'JD'),
        h(
          'div',
          { class: 'jos-head__titles' },
          h('h1', { text: '京东 SP-API 平台' }),
          h('p', { text: 'SP-API 通用请求调试 · 时间戳与 MD5 签名自动生成，请求由主进程直连网关' })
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
        requestDetailsButton
      )
    ),
    h(
      'section',
      { class: 'jos-row jos-row--api' },
      h('h2', { class: 'jos-row__heading section-heading', text: '请选择接口' }),
      h(
        'div',
        { class: 'jos-urlbar' },
        apiSelect,
        methodSelect,
        h('div', { class: 'jos-urlcompose' }, domainSelect, suffixInput)
      )
    ),
    h(
      'section',
      { class: 'jos-row jos-row--address' },
      h('h2', { class: 'jos-row__heading section-heading', text: '请求地址' }),
      h(
        'div',
        { class: 'jos-actionbar' },
        fullUrlControl,
        sendButton,
        curlButton,
        apiLinkButton
      )
    ),
    parametersPanel.node,
    h('div', { class: 'jos-split' }, requestPanel, responsePanel)
  );

  container.appendChild(page);

  /* ---------------- 请求详情 / 历史 ---------------- */
  const requestDetailsDrawer = createRequestDetailsDrawer();
  const authorizationHistoryDialog = createAuthorizationHistoryDialog({ onSelect: restoreAuthorization });

  const historyDialog = createHistoryDialog({
    onRestore: restoreHistory,
    onClear: clearHistory
  });

  /* ---------------- 状态 & 事件 ---------------- */
  function selectedApi() {
    return APIS.find((api) => api.id === state.apiId) || null;
  }

  function currentTimestamp() {
    if (state.timestampMode === 'auto') {
      state.timestamp = String(Date.now());
      parametersPanel.setSystemValue('timestamp', state.timestamp);
    }
    return String(state.timestamp ?? '');
  }

  function validatedTimestamp() {
    const timestamp = currentTimestamp();
    if (!isValidTimestamp(timestamp)) {
      toast(TIMESTAMP_FORMAT_ERROR, { tone: 'error' });
      return null;
    }
    return timestamp;
  }

  function createRequestSnapshot() {
    if (!parametersPanel.validateKeys('headers', true) || !parametersPanel.validateKeys('query', true)) return null;
    const timestamp = validatedTimestamp();
    if (timestamp === null) return null;
    try {
      return buildRequestSnapshot({
        method: state.method,
        url: currentUrlBase(state),
        headerRows: parametersPanel.getHeaderRows(),
        queryRows: parametersPanel.getQueryRows(),
        timestamp,
        body: state.body,
        sentAt: Date.now()
      });
    } catch (error) {
      toast(error.message || '请求参数无效', { tone: 'error' });
      return null;
    }
  }

  function recordLastSent(snapshot) {
    if (!snapshot) return null;
    state.lastSent = { ...snapshot, draftFingerprint: requestDraftFingerprint() };
    parametersPanel.setSystemValue('sign', snapshot.sign);
    requestDetailsDrawer.setSnapshot(state.lastSent);
    staleTag.hidden = true;
    return state.lastSent;
  }

  function preview() {
    if (document.activeElement !== requestAddressInput && !requestAddressInput.hasAttribute('aria-invalid')) {
      requestAddressInput.value = currentUrl(state);
    }
    const api = selectedApi();
    apiLinkButton.disabled = !api?.docsUrl;
    apiLinkButton.title = api?.docsUrl
      ? `打开「${api.name}」的京东官方 API 文档`
      : '请选择接口后打开对应的京东 API 文档';
    syncEnvironmentTheme();
    updateStale();
  }

  function updateAddressFromInput(showError = false) {
    const value = requestAddressInput.value.trim();
    state.requestUrl = value;
    try {
      const parsed = parseRequestAddress(value);
      state.domain = parsed.domain;
      state.suffix = parsed.suffix;
      const currentRows = parametersPanel.getQueryRows();
      const currentSignature = JSON.stringify(currentRows.map(({ key, value: rowValue, enabled }) => ({ key, value: rowValue, enabled })));
      const importedSignature = JSON.stringify(parsed.queryRows.map(({ key, value: rowValue, enabled }) => ({ key, value: rowValue, enabled })));
      if (currentSignature !== importedSignature) {
        parametersPanel.setQueryRows(parsed.queryRows);
        state.queryRows = parametersPanel.getQueryRows();
        saveQuerySession(state.apiId, state.queryRows);
      }
      domainSelect.value = parsed.domain;
      suffixInput.value = parsed.suffix;
      requestAddressInput.removeAttribute('aria-invalid');
      saveDraft();
      persistJosSoon();
      previewSoon();
      return true;
    } catch (error) {
      requestAddressInput.setAttribute('aria-invalid', 'true');
      if (showError) {
        toast(error.message || '请求地址无效', { tone: 'error' });
        requestAddressInput.focus();
      }
      return false;
    }
  }

  function refreshAddressFromParts() {
    state.requestUrl = '';
    requestAddressInput.removeAttribute('aria-invalid');
    requestAddressInput.value = currentUrl(state);
  }
  const previewSoon = debounce(preview, 80);
  const timestampTimer = setInterval(() => {
    if (state.timestampMode !== 'auto') return;
    state.timestamp = String(Date.now());
    parametersPanel.setSystemValue('timestamp', state.timestamp);
    updateStale();
  }, 1000);

  function updateRequestEmpty() {
    const empty = !state.body.trim();
    requestEmpty.hidden = !empty;
    if (!empty) return;

    if (hasNoRequestBody(state.method)) {
      requestEmptyTitle.textContent = `${state.method} 请求无需填写请求体`;
      requestEmptyHint.textContent = '继续填写请求后缀和凭据，然后点击发送。';
    } else if (state.apiId) {
      requestEmptyTitle.textContent = '请求报文为空';
      requestEmptyHint.textContent = '点击“示例”载入报文，或直接在此编辑请求内容。';
    } else {
      requestEmptyTitle.textContent = '先选择接口或编辑请求';
      requestEmptyHint.textContent = '选择接口后可载入示例，也可以直接填写通用请求报文。';
    }
  }

  function updateStale() {
    if (!state.lastSent) {
      staleTag.hidden = true;
      return;
    }
    const changed = state.lastSent.draftFingerprint !== requestDraftFingerprint();
    staleTag.hidden = !changed;
  }

  function requestDraftFingerprint() {
    const headers = parametersPanel.getHeaderRows().map(({ kind, key, value, enabled }) => ({
      kind,
      key,
      value: kind === 'timestamp' && state.timestampMode === 'auto' ? '<auto>' : value,
      enabled
    }));
    return JSON.stringify({
      url: currentUrl(state),
      method: state.method,
      body: hasNoRequestBody(state.method) ? '' : effectiveBody(state.body),
      headers,
      query: parametersPanel.getQueryRows().map(({ key, value, enabled }) => ({ key, value, enabled }))
    });
  }

  function syncMethodUi() {
    const noBody = hasNoRequestBody(state.method);
    methodSelect.dataset.method = state.method.toLowerCase();
    bodyInput.disabled = noBody;
    bodyInput.placeholder = noBody
      ? `${state.method} 请求不发送请求体（签名串也不含 body）`
      : state.apiId
        ? '{\n  "waybillDTO": { ... }\n}'
        : '通用请求模式：手动填写 JSON/XML 请求报文';
    updateRequestEmpty();
  }

  function loadDraftIntoFields() {
    const api = selectedApi();
    const draft = state.drafts[state.apiId || '__general__'] || null;
    state.method = draft?.method || api?.method || 'POST';
    state.suffix = draft?.suffix ?? api?.suffix ?? '';
    state.body = draft?.body ?? '';
    const querySession = getParameterSession().queriesByApi[state.apiId || '__general__'] || [];
    state.queryRows = querySession;
    parametersPanel.setQueryRows(state.queryRows);
    state.queryRows = parametersPanel.getQueryRows();
    apiSelect.value = state.apiId;
    methodSelect.value = state.method || '';
    suffixInput.value = state.suffix;
    bodyInput.value = state.body;
    syncMethodUi();
  }

  function saveDraft() {
    state.drafts[state.apiId || '__general__'] = {
      method: state.method,
      suffix: state.suffix,
      body: state.body
    };
  }

  function persistJos() {
    const persistentDrafts = Object.fromEntries(Object.entries(state.drafts).map(([key, draft]) => [key, {
      method: draft?.method,
      suffix: draft?.suffix,
      body: draft?.body,
      queryRows: undefined
    }]));
    store.setSettings({
      jos: {
        api: state.apiId,
        apiSelected: Boolean(state.apiId),
        domain: state.domain,
        domainSelected: true,
        identity: state.identity,
        timestampMode: state.timestampMode,
        timestamp: state.timestampMode === 'manual' ? state.timestamp : '',
        headers: undefined,
        drafts: persistentDrafts
      }
    });
  }
  const persistJosSoon = debounce(persistJos, 300);

  function setSendingUi(sending) {
    sendButton.disabled = sending;
    sendSpinner.hidden = !sending;
    sendIcon.hidden = sending;
    sendLabel.textContent = sending ? '发送中' : '发送';
  }

  function syncEnvironmentTheme() {
    page.dataset.environment = state.domain === 'prod' ? 'prod' : 'pre';
  }

  async function confirmGenericRequest() {
    if (state.apiId) return true;
    const confirmed = await confirmDialog({
      title: '尚未选择接口',
      description: '当前将使用通用请求模式发送：不会自动带入接口方法、请求后缀或示例报文。请确认你已经手动填写了请求方法、后缀和报文。',
      confirmText: '继续发送',
      cancelText: '返回选择接口'
    });
    if (!confirmed) apiSelect.focus();
    return confirmed;
  }

  async function confirmEmptySuffix() {
    if (state.suffix.trim()) return true;
    const confirmed = await confirmDialog({
      title: '请求后缀为空',
      description: `当前请求地址将是 ${currentUrl(state)}。这通常不是具体接口地址，请确认你确实要向网关根地址发送请求。`,
      confirmText: '继续发送',
      cancelText: '返回填写后缀',
      danger: true
    });
    if (!confirmed) suffixInput.focus();
    return confirmed;
  }

  async function confirmProductionRequest(api) {
    if (state.domain !== 'prod') return true;
    return confirmDialog({
      title: '确认发送到正式环境？',
      description: `目标地址：${currentUrl(state)}。${api ? `接口：${api.name}。` : '当前为通用请求模式。'}正式环境可能产生真实运单、费用或其他业务影响，请确认凭据、方法、后缀和请求报文均正确。`,
      confirmText: '确认发送',
      cancelText: '取消发送',
      danger: true
    });
  }

  /* ---------------- 交互 ---------------- */
  apiSelect.addEventListener('change', () => {
    saveDraft();
    state.apiId = apiSelect.value;
    loadDraftIntoFields();
    refreshAddressFromParts();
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
    refreshAddressFromParts();
    persistJosSoon();
    previewSoon();
  });

  suffixInput.addEventListener('input', () => {
    state.suffix = suffixInput.value;
    refreshAddressFromParts();
    saveDraft();
    persistJosSoon();
    previewSoon();
  });

  requestAddressInput.addEventListener('input', () => {
    updateAddressFromInput();
    previewSoon();
  });
  requestAddressInput.addEventListener('paste', () => {
    setTimeout(() => {
      if (!updateAddressFromInput(true)) return;
      preview();
    }, 0);
  });
  requestAddressInput.addEventListener('change', () => {
    if (!updateAddressFromInput(true)) return;
    preview();
  });

  bodyInput.addEventListener('input', () => {
    state.body = bodyInput.value;
    updateRequestEmpty();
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
  apiLinkButton.addEventListener('click', async () => {
    const api = selectedApi();
    if (!api?.docsUrl) return;
    try {
      await window.toolbox.shell.openExternal(api.docsUrl);
    } catch (error) {
      console.error('[jos] 打开 API 文档失败', error);
      toast(`打开「${api.name}」的 API 文档失败`, { tone: 'error' });
    }
  });

  bodyTab.addEventListener('click', () => switchTab('body'));
  headersTab.addEventListener('click', () => switchTab('headers'));

  function handleSample() {
    const api = selectedApi();
    if (!api) {
      apiSelect.focus();
      void confirmDialog({
        title: '暂无可用示例',
        description: '请先选择一个已登记的接口，页面会自动带出该接口的示例能力；也可以继续使用通用请求模式手动填写报文。',
        confirmText: '知道了',
        cancelText: '返回'
      });
      return;
    }
    if (hasNoRequestBody(state.method)) {
      void confirmDialog({
        title: `${state.method} 接口无请求体`,
        description: '当前请求方法不会发送请求体，签名串也不包含 body。请根据接口文档填写请求后缀或查询参数。',
        confirmText: '知道了',
        cancelText: '返回'
      });
      return;
    }
    state.body = api.sample;
    bodyInput.value = api.sample;
    updateRequestEmpty();
    saveDraft();
    persistJosSoon();
    preview();
    toast(`已填充「${api.name}」示例报文`, { tone: 'success' });
  }

  function handleFormat() {
    transformRequest('format');
  }

  function handleCompress() {
    transformRequest('compress');
  }

  function transformRequest(mode) {
    try {
      const transformed = transformPayload(state.body, mode);
      state.body = transformed.text;
      bodyInput.value = state.body;
      updateRequestEmpty();
      saveDraft();
      persistJosSoon();
      preview();
      toast(`已${mode === 'format' ? '格式化' : '压缩'} ${transformed.kind} 请求报文`, { tone: 'success' });
    } catch (error) {
      toast(error.message || '无法处理报文', { tone: 'error' });
    }
  }

  function transformResponse(mode) {
    if (!state.hasResponse || !state.rawResponse.trim()) {
      toast('当前没有可处理的响应报文', { tone: 'error' });
      return;
    }

    try {
      const source = state.responseDisplayText || state.rawResponse;
      const transformed = transformPayload(source, mode);
      state.responseDisplayText = transformed.text;
      state.responseFormatted = mode === 'format' && transformed.kind === 'JSON';
      state.responseJson = state.responseFormatted ? transformed.data : null;
      switchTab('body');
      renderResponse(transformed.text, byteLength(transformed.text));
      toast(`已${mode === 'format' ? '格式化' : '压缩'} ${transformed.kind} 响应报文`, { tone: 'success' });
    } catch (error) {
      toast(error.message || '无法处理响应报文', { tone: 'error' });
    }
  }

  function requestCopyText() {
    return state.body;
  }

  function responseCopyText() {
    return state.responseDisplayText || state.rawResponse;
  }

  function handleClear() {
    state.body = '';
    bodyInput.value = '';
    updateRequestEmpty();
    saveDraft();
    persistJosSoon();
    preview();
  }

  function openRequestDetails() {
    requestDetailsDrawer.open(state.lastSent);
  }

  async function saveCurrentAuthorization() {
    const values = {
      token: parametersPanel.getHeaderRows().find((row) => row.kind === 'token')?.value || '',
      appKey: parametersPanel.getHeaderRows().find((row) => row.kind === 'appKey')?.value || '',
      secret: parametersPanel.getHeaderRows().find((row) => row.kind === 'secret')?.value || ''
    };
    if (!values.appKey.trim() || !values.token.trim() || !values.secret.trim()) {
      const missing = !values.appKey.trim() ? 'X-JOS-App-Key' : !values.token.trim() ? 'X-JOS-Access-Token' : 'X-JOS-App-Secret';
      toast(`请先填写 ${missing}`, { tone: 'error' });
      parametersPanel.focusSystem(missing === 'X-JOS-App-Key' ? 'appKey' : missing === 'X-JOS-Access-Token' ? 'token' : 'secret');
      return;
    }

    try {
      const result = await store.saveCredentialHistory(values);
      if (result?.status === 'duplicate') {
        toast('相同 App-Key 与 Access-Token 已保存；原记录未覆盖', { tone: 'warning' });
        return;
      }
      await store.saveCredentials({ ...values, remember: true });
      toast('授权参数已加密保存到本机', { tone: 'success' });
    } catch (error) {
      toast(error?.message || '授权参数保存失败', { tone: 'error', duration: 3600 });
    }
  }

  function showAuthorizationHistory() {
    authorizationHistoryDialog.open(store.credentialHistory);
  }

  async function restoreAuthorization(record) {
    const values = {
      token: String(record?.token || ''),
      appKey: String(record?.appKey || ''),
      secret: String(record?.secret || '')
    };
    parametersPanel.replaceCredentials({ ...values, identity: state.identity });
    state.token = values.token;
    state.appKey = values.appKey;
    state.secret = values.secret;
    try {
      await store.saveCredentials({ ...values, remember: true });
    } catch (error) {
      console.error('[jos] 恢复授权参数后更新当前凭据失败', error);
    }
    preview();
    toast('已填入历史授权参数', { tone: 'success' });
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
    responseBody.hidden = !(showBody && ['body', 'error', 'loading'].includes(state.view) && !state.responseFormatted);
    responseTree.hidden = !(showBody && state.view === 'body' && state.responseFormatted);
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
    if (size > BIG_RESPONSE && !state.bigExpanded && !state.responseFormatted) {
      state.view = 'big';
      renderBigResponse(pretty, size);
    } else {
      state.view = 'body';
      if (state.responseFormatted) {
        responseTree.replaceChildren(renderJsonTree(state.responseJson));
        responseTree.scrollTop = 0;
      } else {
        responseTree.replaceChildren();
        responseBody.innerHTML = highlightJson(pretty);
        responseBody.scrollTop = 0;
      }
    }
    syncResponseVisibility();
  }

  /* ---------------- 发送 ---------------- */
  async function send() {
    if (state.sending) return;
    if (!updateAddressFromInput(true)) return;
    saveDraft();
    persistJos();

    if (!(await confirmGenericRequest())) return;
    if (!state.method) {
      await confirmDialog({
        title: '尚未选择请求方法',
        description: '通用请求模式需要明确的 HTTP 方法。请选择 GET、POST、PUT、PATCH 或 DELETE 后再发送。',
        confirmText: '返回选择方法',
        cancelText: '取消'
      });
      methodSelect.focus();
      return;
    }
    if (!(await confirmEmptySuffix())) return;
    const api = selectedApi();
    if (!(await confirmProductionRequest(api))) return;
    const snapshot = createRequestSnapshot();
    if (!snapshot) return;
    const { url, method, headers, body } = snapshot;
    recordLastSent(snapshot);
    closeBigResponse();

    state.sending = true;
    setSendingUi(true);
    state.hasResponse = false;
    state.rawResponse = '';
    state.responseDisplayText = '';
    state.responseFormatted = false;
    state.responseJson = null;
    responseTree.replaceChildren();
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

    try {
      const response = await sendRequest({
        url,
        method,
        headers,
        body
      });

      const text = response.body || '';
      const size = byteLength(text);
      state.rawResponse = text;
      state.responseDisplayText = text;
      state.responseHeaders = response.headers || {};
      state.hasResponse = true;
      state.bigExpanded = false;
      state.responseFormatted = false;
      state.responseJson = null;

      const tone = statusTone(response.status);
      statusPill.className = `pill pill--${tone}`;
      statusPill.textContent = String(response.status);

      responseMeta.textContent = formatMs(response.ms);

      const errors = parseErrorList(text);
      renderErrors(errors);
      renderResponseHeaders(state.responseHeaders);

      let pretty = text;
      try {
        state.responseJson = JSON.parse(text);
        state.responseFormatted = true;
        pretty = JSON.stringify(state.responseJson, null, 2);
        state.responseDisplayText = pretty;
      } catch {
        /* 非 JSON 原样展示 */
      }
      renderResponse(pretty, size);

      void store.addHistory({
        apiId: state.apiId,
        apiName: api?.name || '通用请求',
        method,
        url: stripUrlQuery(url),
        status: response.status,
        ok: response.status >= 200 && response.status < 300,
        ms: response.ms,
        size,
        body,
        error: errors[0]?.message || ''
      });
    } catch (error) {
      const message = error?.message || String(error);
      state.rawResponse = '';
      state.responseDisplayText = '';
      state.hasResponse = false;
      state.responseFormatted = false;
      state.responseJson = null;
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
        apiName: api?.name || '通用请求',
        method,
        url: stripUrlQuery(url),
        status: 0,
        ok: false,
        ms: 0,
        size: 0,
        body,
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
    if (!state.lastSent) {
      toast('请先发送一次请求，再查看对应的 cURL 命令', { tone: 'warning' });
      return;
    }
    showCurlDialog(toCurl(state.lastSent));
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
    const historyPath = stripUrlQuery(entry.url || '');
    const domain = Object.values(DOMAINS).find((item) => historyPath.startsWith(item.url));
    if (domain) {
      state.domain = domain.id;
      domainSelect.value = domain.id;
      state.suffix = historyPath.slice(domain.url.length).replace(/^\/+/, '');
    }
    parametersPanel.setQueryRows([]);
    state.queryRows = [];
    saveQuerySession(state.apiId, []);
    refreshAddressFromParts();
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
  parametersPanel.setTimestampMode(state.timestampMode === 'auto');
  parametersPanel.setSystemValue('timestamp', state.timestamp);
  state.headerRows = parametersPanel.getHeaderRows();
  state.queryRows = parametersPanel.getQueryRows();
  saveHeaderSession(state.headerRows, state.timestampMode);
  saveQuerySession(state.apiId, state.queryRows);
  syncResponseVisibility();
  syncEnvironmentTheme();
  preview();

  // 冒烟测试/截图用：直接渲染一条固定响应，避免依赖真实网关与凭据。
  if (new URLSearchParams(location.search).has('smoke')) {
    page.__renderDemoRequest = () => {
      parametersPanel.replaceCredentials({ token: 'smoke-token', appKey: 'smoke-app-key', secret: 'smoke-secret', identity: 'vender' });
      state.method = 'GET';
      methodSelect.value = 'GET';
      syncMethodUi();
      state.queryRows = [{ id: 'smoke-query', key: 'scopeSet', value: 'carrier', enabled: true }];
      parametersPanel.setQueryRows(state.queryRows);
      saveQuerySession(state.apiId, state.queryRows);
      preview();
      return recordLastSent(createRequestSnapshot());
    };
    page.__renderDemoResponse = ({ status = 400, body, headers = {}, ms = 128 }) => {
      const text = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
      state.rawResponse = text;
      state.responseDisplayText = text;
      state.responseHeaders = headers;
      state.hasResponse = true;
      state.responseTab = 'body';
      state.bigExpanded = false;
      state.responseFormatted = false;
      state.responseJson = null;
      responseTree.replaceChildren();
      const tone = statusTone(status);
      statusPill.className = `pill pill--${tone}`;
      statusPill.textContent = String(status);
      responseMeta.textContent = formatMs(ms);
      renderErrors(parseErrorList(text));
      renderResponseHeaders(headers);
      let pretty = text;
      try {
        state.responseJson = JSON.parse(text);
        state.responseFormatted = true;
        pretty = JSON.stringify(state.responseJson, null, 2);
        state.responseDisplayText = pretty;
      } catch {
        /* 原样展示 */
      }
      renderResponse(pretty, byteLength(text));
      switchTab('body');
    };
    page.__getDemoResponseSource = () => state.rawResponse;
    page.__getDemoCopyTexts = () => ({ request: requestCopyText(), response: responseCopyText() });
  }

  return () => {
    clearInterval(timestampTimer);
    previewSoon.cancel();
    persistJosSoon.cancel();
    saveDraft();
    saveHeaderSession(parametersPanel.getHeaderRows(), state.timestampMode);
    saveQuerySession(state.apiId, parametersPanel.getQueryRows());
    persistJos();
    parametersPanel.destroy();
    requestDetailsDrawer.destroy();
    authorizationHistoryDialog.destroy();
    historyDialog.destroy();
  };
}
