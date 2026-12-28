import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { store as appStore } from '../../core/store.js';
import { toast } from '../../core/toast.js';
import { confirmDialog } from '../../core/modal.js';
import { copyText } from '../../core/clipboard.js';
import { byteLength, escapeHtml, formatBytes, formatMs, debounce } from '../../core/format.js';
import { highlightJson } from '../../core/json.js';
import { renderJsonTree } from '../../core/json-tree.js';
import { createJsonContextMenu } from '../../core/json-context-menu.js';
import { HTTP_METHODS } from '../../../shared/http-methods.js';
import { getDefaultRendererPlatform } from '../../../platforms/renderer-registry.js';
import { parseQueryRows, buildUrlWithQuery, stripUrlQuery } from './query-params.js';
import { buildRequestPayload } from './request-builder.js';
import { sendRequest, parseErrorList, headerEntries, statusTone } from './transport.js';
import { createRequestDetailsDrawer } from './drawer.js';
import { createRequestParametersPanel } from './request-parameters.js';
import { createPageSearchBar, createPageSearchController } from './page-search.js';
import { createAuthorizationHistoryDialog } from './authorization-history.js';
import { createHistoryDialog } from './history.js';
import { getParameterSession as globalGetParameterSession, saveHeaderSession as globalSaveHeaderSession } from './session.js';
import { resolvePathTemplate, extractPathParameters, displayPathPlaceholders, getPathParameterFields, hasPathParameters } from '../../../shared/path-parameters.js';
import { createHistorySnapshot, historyDetailSnapshot } from '../../../shared/request-history.js';
import { createPathParametersDialog } from './path-parameters-dialog.js';

const BIG_RESPONSE = 200 * 1024;
function isValidConfiguredTimestamp(row, value) {
  const text = String(value ?? '');
  const type = row?.controlType || 'timestamp13';
  if (type === 'timestamp13') return /^\d{13}$/.test(text);
  if (type === 'timestamp10') return /^\d{10}$/.test(text);
  if (type !== 'standardTimestamp') return true;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
    && Number(hourText) <= 23 && Number(minuteText) <= 59 && Number(secondText) <= 59;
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
  const environments = state.environments || [];
  const domain = environments.find((item) => item.id === state.domain)
    || environments.find((item) => item.production !== true)
    || environments[0];
  if (!domain) return '';
  const suffix = String(state.suffix || '').trim().replace(/^\/+/, '');
  if (!suffix) return domain.url;
  return suffix.startsWith('?') ? `${domain.url}${suffix}` : `${domain.url}/${suffix}`;
}

function currentUrl(state) {
  try {
    return displayPathPlaceholders(buildUrlWithQuery(currentUrlBase(state), state.parametersInUrl === false ? [] : state.queryRows || []));
  } catch {
    return currentUrlBase(state);
  }
}

function parseRequestAddress(value, environments, resolveEnvironment) {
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

  const match = resolveEnvironment(environments, parsed.toString());
  if (!match) return { registered: false, url: parsed.toString() };
  return {
    registered: true,
    domain: match.environmentId,
    suffix: displayPathPlaceholders(match.suffix),
    queryRows: parseQueryRows(match.query)
  };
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

export function mountJosTester(container, ctx) {
  const store = ctx.requestStore || appStore;
  const getParameterSession = ctx.parameterSession?.get || globalGetParameterSession;
  const saveHeaderSession = ctx.parameterSession?.save || globalSaveHeaderSession;
  const saved = store.settings.jos || {};
  let configKey = JSON.stringify([saved.addressConfig, saved.parameterConfig]);
  const platform = ctx.platform || getDefaultRendererPlatform();
  const normalizeSuffix = (value) => {
    const text = displayPathPlaceholders(String(value ?? ''));
    return platform.normalizeSuffix ? platform.normalizeSuffix(text) : text;
  };
  const platformId = platform.id;
  const addressAdapter = platform.addressConfig;
  const parameterAdapter = platform.parameterConfig;
  const querySystems = parameterAdapter.systemLocation === 'query';
  let addressConfig = saved.addressConfig || addressAdapter.default;
  try {
    addressAdapter.validate(addressConfig);
    addressAdapter.getPlatform(addressConfig, platformId);
  } catch (error) {
    console.error('[jos] 地址配置无效，使用默认配置', error);
    addressConfig = addressAdapter.default;
  }
  const platformAddress = addressAdapter.getPlatform(addressConfig, platformId);
  const apiCatalog = addressAdapter.getApis(addressConfig, platformId);
  const environmentCatalog = addressAdapter.getEnvironments(addressConfig, platformId);
  const parameterConfig = saved.parameterConfig || parameterAdapter.default;
  const parameterSession = getParameterSession();
  let validParameterConfig = parameterConfig;
  try {
    parameterAdapter.validate(validParameterConfig);
  } catch (error) {
    console.error('[jos] 参数配置无效，使用默认配置', error);
    validParameterConfig = parameterAdapter.default;
  }
  const parameterDefaults = parameterAdapter.resolve(validParameterConfig, '');
  const identityDefinition = parameterDefaults.headerConfig.find((row) => row.fieldId === 'identity');
  const identityOptions = identityDefinition?.options?.map((option) => String(option.value)) || [];
  const sessionIdentity = parameterSession.headers?.find((row) => (row.fieldId || row.kind) === 'identity')?.value;
  const sessionTimestamp = parameterSession.headers?.find((row) => (row.fieldId || row.kind) === 'timestamp')?.value;
  const authorizationValues = platform.authorization.readValues(parameterSession.headers || []);
  const savedDrafts = Object.fromEntries(Object.entries(saved.drafts || {}).map(([key, draft]) => {
    const source = draft?.overrides || draft || {};
    const overrides = {};
    if (Object.hasOwn(source, 'method')) overrides.method = source.method;
    if (Object.hasOwn(source, 'suffix')) overrides.suffix = String(source.suffix ?? '').split(/[?#]/, 1)[0];
    if (Object.hasOwn(source, 'body')) overrides.body = source.body;
    return [key, { overrides }];
  }));

  const state = {
    apiId: '',
    platformId,
    platformName: platformAddress.name,
    parametersInUrl: platform.parametersInUrl,
    addressConfig,
    apis: apiCatalog,
    environments: environmentCatalog,
    addressRegistered: true,
    domain: saved.domainSelected === true && environmentCatalog.some((item) => item.id === saved.domain)
      ? saved.domain
      : (environmentCatalog.find((item) => item.production !== true) || environmentCatalog[0]).id,
    requestUrl: '',
    manualPathTemplate: '',
    identity: identityOptions.includes(sessionIdentity) ? sessionIdentity : String(identityDefinition?.defaultValue ?? ''),
    drafts: savedDrafts,
    headerPreferences: parameterSession.headers || [],
    headerRows: [],
    queryRows: [],
    method: 'POST',
    suffix: '',
    body: '',
    authorizationValues,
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
    ...apiCatalog.map((api) => h('option', { value: api.id, text: `${api.name}（${api.apiName}）` }))
  );
  const methodSelect = h(
    'select',
    { class: 'select jos-urlbar__method', title: '请求方法', 'data-testid': 'jos-method' },
    ...HTTP_METHODS.map((method) => h('option', { value: method, text: method }))
  );
  const domainSelect = h(
    'select',
    { class: 'select jos-urlbar__domain', title: '域名', 'data-testid': 'jos-domain' },
    ...environmentCatalog.map((domain) =>
      h('option', { value: domain.id, text: `${domain.label} · ${new URL(domain.url).host}` })
    )
  );
  const suffixInput = h('input', {
    class: 'input jos-urlbar__suffix',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: '请输入请求后缀',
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
  const apiLinkButton = h(
    'button',
    {
      class: 'btn jos-api-link',
      type: 'button',
      title: '请选择接口后打开对应的 API 文档',
      'aria-label': '打开当前所选接口的 API 文档',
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
    'aria-label': '请求报文'
  });
  const requestEmptyTitle = h('strong', { text: '先选择接口或编辑请求' });
  const requestEmpty = h(
    'div',
    { class: 'empty jos-request-empty', 'aria-hidden': 'true' },
    h('span', { class: 'empty__icon' }, icon('terminal', 20)),
    requestEmptyTitle
  );
  const statusPill = h('span', { class: 'pill pill--muted', text: '未发送', 'data-testid': 'jos-status' });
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
    h('strong', { text: '还没有发送过请求' })
  );
  const requestExpandButton = h('button', {
    class: 'icon-btn jos-request-tool', type: 'button', title: '展开请求报文',
    'aria-label': '展开请求报文', 'aria-expanded': 'false', 'data-testid': 'jos-request-expand',
    onclick: () => togglePayloadExpanded('request')
  }, icon('expand', 15));
  const responseExpandButton = h('button', {
    class: 'icon-btn jos-request-tool', type: 'button', title: '展开响应报文',
    'aria-label': '展开响应报文', 'aria-expanded': 'false', 'data-testid': 'jos-response-expand',
    onclick: () => togglePayloadExpanded('response')
  }, icon('expand', 15));

  const requestPanel = h(
    'section',
    { class: 'panel jos-panel jos-request-panel' },
    h(
      'header',
      { class: 'panel__head' },
      h('span', { class: 'panel__title section-heading', text: '请求报文' }),
      h('span', { class: 'panel__spacer' }),
      h(
        'div',
        { class: 'jos-request-tools' },
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '恢复接口配置默认值', 'aria-label': '恢复接口配置默认值', onclick: handleResetApiDefaults }, icon('refresh', 14)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '示例', 'aria-label': '示例', onclick: handleSample }, icon('sample', 15)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '格式化 JSON/XML 报文', 'aria-label': '格式化报文', onclick: handleFormat }, icon('json-format', 15)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '压缩 JSON/XML 报文', 'aria-label': '压缩报文', onclick: handleCompress }, icon('compress', 15)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '清空', 'aria-label': '清空', onclick: handleClear }, icon('trash', 14)),
        h('button', { class: 'icon-btn jos-request-tool', type: 'button', title: '复制', 'aria-label': '复制', onclick: () => copyText(requestCopyText(), '请求报文已复制') }, icon('copy', 14)),
        requestExpandButton
      )
    ),
    h('div', { class: 'panel__body' }, bodyInput, requestEmpty)
  );

  const responsePanel = h(
    'section',
    { class: 'panel jos-panel jos-response-panel' },
    h(
      'header',
      { class: 'panel__head jos-response__head' },
      h('span', { class: 'panel__title section-heading', text: '响应报文' }),
      statusPill,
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
      responseExpandButton
    ),
    errorStrip,
    h('div', { class: 'panel__body json-output-tree jos-response-surface' }, responseBody, responseTree, responseHeadersPre, responseEmpty, bigResponse)
  );

  const parametersPanel = createRequestParametersPanel({
    config: validParameterConfig,
    parameterConfig: parameterAdapter,
    apiId: state.apiId,
    headers: state.headerPreferences,
    query: [],
    headerValues: {
      ...platform.authorization.toSystemValues(state.authorizationValues),
      identity: state.identity,
      ...(sessionTimestamp ? { timestamp: sessionTimestamp } : querySystems ? {} : { timestamp: String(Date.now()) }),
      signature: ''
    },
    onHeadersChange(rows) {
      state.headerRows = rows;
      if (!querySystems) {
        state.authorizationValues = platform.authorization.readValues(rows);
        state.identity = rows.find((row) => row.kind === 'identity')?.value || '';
        saveHeaderSession(rows);
      }
      previewSoon();
    },
    onQueryChange(rows) {
      state.queryRows = rows;
      // Send parses this same address. Keep it current immediately, even when
      // the user sends before the debounced preview has had a chance to run.
      if (document.activeElement !== requestAddressInput && !requestAddressInput.hasAttribute('aria-invalid')) {
        requestAddressInput.value = currentUrl(state);
      }
      if (querySystems) {
        state.authorizationValues = platform.authorization.readValues(rows);
        saveHeaderSession(rows);
      }
      saveDraft();
      previewSoon();
    },
    onContentTypeChange() {
      previewSoon();
    },
    onTimestampBlur(value, input, row) {
      const type = row?.controlType || 'timestamp13';
      const invalid = !isValidConfiguredTimestamp(row, value);
      input.setAttribute('aria-invalid', invalid ? 'true' : 'false');
      if (invalid) toast(`${row?.key || '时间戳'} 格式与配置的时间戳类型不匹配（${type}）`, { tone: 'error' });
    },
  });
  state.headerRows = parametersPanel.getHeaderRows();
  state.queryRows = parametersPanel.getQueryRows();

  const saveAuthorizationButton = h(
    'button',
    { class: 'btn btn--sm jos-auth-save', type: 'button', 'data-testid': 'jos-save-auth', onclick: saveCurrentAuthorization },
    icon('save', 16),
    h('span', { text: '保存当前授权参数' })
  );
  const showAuthorizationHistoryButton = h(
    'button',
    { class: 'btn btn--sm jos-auth-history', type: 'button', 'data-testid': 'jos-show-auth-history', onclick: showAuthorizationHistory },
    icon('history', 16),
    h('span', { text: '显示历史授权参数' })
  );
  const authorizationCard = h(
    'section',
    { class: 'jos-auth-actions', 'aria-labelledby': 'jos-auth-heading' },
    h('h2', { id: 'jos-auth-heading', class: 'section-heading jos-auth-actions__title', text: '保存参数' }),
    h('div', { class: 'jos-auth-actions__buttons' }, saveAuthorizationButton, showAuthorizationHistoryButton)
  );

  const requestDetailsButton = h(
    'button',
    { class: 'btn btn--sm', type: 'button', 'data-testid': 'jos-open-credentials', onclick: () => openRequestDetails() },
    icon('key', 14),
    h('span', { text: '请求详情' })
  );

  const requestAddressCard = h(
    'section',
    { class: 'jos-address-card', 'aria-labelledby': 'jos-address-heading' },
    h('h2', { id: 'jos-address-heading', class: 'section-heading jos-address-card__title', text: '请求地址' }),
    h(
      'div',
      { class: 'jos-urlbar' },
      apiSelect,
      methodSelect,
      h('div', { class: 'jos-urlcompose' }, domainSelect, suffixInput)
    ),
    h(
      'div',
      { class: 'jos-actionbar' },
      fullUrlControl,
      sendButton,
      apiLinkButton
    )
  );
  const scrollRegion = h(
    'div',
    { class: 'jos-scroll-region', 'data-testid': 'jos-scroll-region' },
    parametersPanel.node,
    authorizationCard,
    h('div', { class: 'jos-split' }, requestPanel, responsePanel)
  );
  const pageSearchBar = createPageSearchBar();

  const page = h(
    'div',
    { class: 'jos-page', 'data-platform-id': platformId },
    h(
      'header',
      { class: 'jos-head' },
      h(
        'div',
        { class: 'jos-head__main' },
        platform.logoUrl
          ? h('img', { class: 'jos-head__logo', src: platform.logoUrl, alt: '', 'aria-hidden': 'true' })
          : h('span', { class: 'jos-head__icon', 'aria-hidden': 'true' }, platform.brandMark || 'JD'),
        h(
          'div',
          { class: 'jos-head__titles' },
          h('h1', { text: platformAddress.name })
        )
      ),
      h(
        'div',
        { class: 'jos-head__actions' },
        h(
          'button',
          { class: 'btn btn--sm', type: 'button', onclick: () => historyDialog.open(store.history) },
          icon('history', 14),
          h('span', { text: '请求历史' })
        ),
        requestDetailsButton
      )
    ),
    pageSearchBar,
    requestAddressCard,
    scrollRegion
  );

  container.appendChild(page);
  const responseKeyMenu = createJsonContextMenu(page, responseTree);
  const pageSearchController = createPageSearchController(page, pageSearchBar);
  let expandedPayload = null;
  let previousScrollTop = 0;

  function togglePayloadExpanded(kind) {
    const next = expandedPayload === kind ? null : kind;
    if (!expandedPayload && next) previousScrollTop = scrollRegion.scrollTop;
    expandedPayload = next;
    page.classList.toggle('is-payload-expanded', Boolean(next));
    if (next) page.dataset.expandedPanel = next;
    else delete page.dataset.expandedPanel;
    for (const [side, button] of [['request', requestExpandButton], ['response', responseExpandButton]]) {
      const expanded = next === side;
      const label = `${expanded ? '还原' : '展开'}${side === 'request' ? '请求' : '响应'}报文`;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-expanded', String(expanded));
      button.replaceChildren(icon(expanded ? 'collapse' : 'expand', 15));
    }
    if (!next) scrollRegion.scrollTop = previousScrollTop;
    (kind === 'request' ? requestExpandButton : responseExpandButton).focus({ preventScroll: true });
  }

  function onPayloadKeyDown(event) {
    if (!page.isConnected) return;
    if (event.key !== 'Escape' || event.defaultPrevented || !expandedPayload || !pageSearchBar.hidden) return;
    if (document.querySelector('.modal-overlay:not([hidden]), .drawer.is-open')) return;
    event.preventDefault();
    togglePayloadExpanded(expandedPayload);
  }
  document.addEventListener('keydown', onPayloadKeyDown);

  /* ---------------- 请求详情 / 历史 ---------------- */
  const requestDetailsDrawer = createRequestDetailsDrawer({ signatureInfo: platform.signature });
  const historyDetailsDrawer = createRequestDetailsDrawer({ signatureInfo: platform.signature, historyMode: true });
  const pathParametersDialog = createPathParametersDialog();
  let pathPromptPending = false;
  let historyViewToken = 0;
  let disposed = false;
  const authorizationHistoryDialog = createAuthorizationHistoryDialog({
    store,
    parameterLocation: querySystems ? '请求参数' : '请求头',
    onSelect: restoreAuthorization,
    platformName: platformAddress.name,
    authorizationFields: platform.authorization.fields
  });

  const historyDialog = createHistoryDialog({
    onSelect: showHistory,
    onClear: clearHistory
  });

  /* ---------------- 状态 & 事件 ---------------- */
  function selectedApi() {
    return state.apis.find((api) => api.id === state.apiId) || null;
  }

  function requestBodyEnabled() {
    const api = selectedApi();
    return (!hasNoRequestBody(state.method) || platform.logicalBodyForBodyless) && api?.requestBody !== false;
  }

  function currentPathTemplate(allowUnresolved = false) {
    const base = state.environments.find((environment) => environment.id === state.domain)?.url || '';
    const absolute = (suffix) => `${base.replace(/\/+$/, '')}/${String(suffix).replace(/^\/+/, '')}`;
    const selectedTemplate = selectedApi() ? absolute(selectedApi().suffix) : '';
    return resolvePathTemplate({
      template: hasPathParameters(selectedTemplate) ? selectedTemplate : state.manualPathTemplate,
      url: currentUrlBase(state),
      candidates: state.apis.map((api) => absolute(api.suffix)),
      allowUnresolved
    });
  }

  function syncLinkedParameters() {
    if (!parameterAdapter.linkedValues) return;
    try {
      parametersPanel.replaceSystemValues(parameterAdapter.linkedValues({ urlBase: currentUrlBase(state), body: requestBodyEnabled() ? state.body : '' }), { silent: true });
      state.queryRows = parametersPanel.getQueryRows();
    } catch { /* Invalid manual address is reported by normal request validation. */ }
  }

  function createRequestPayload() {
    syncLinkedParameters();
    if (!parametersPanel.validateKeys('headers', true) || !parametersPanel.validateKeys('query', true)) return null;
    parametersPanel.refreshAutomaticValues?.();
    try {
      return buildRequestPayload({
        platformId: state.platformId,
        apiId: state.apiId,
        method: state.method,
        urlBase: currentUrlBase(state),
        urlTemplate: currentPathTemplate(),
        headerRows: parametersPanel.getHeaderRows(),
        queryRows: parametersPanel.getQueryRows(),
        contentType: parametersPanel.getContentType?.() ?? 'application/json',
        body: requestBodyEnabled() ? state.body : '',
        sentAt: Date.now()
      });
    } catch (error) {
      toast(error.message || '请求参数无效', { tone: 'error' });
      return null;
    }
  }

  function recordLastSent(snapshot) {
    if (!snapshot) return null;
    state.lastSent = { ...snapshot };
    parametersPanel.setSystemValue('sign', snapshot.sign || '');
    if (snapshot.computedValues) parametersPanel.replaceSystemValues(snapshot.computedValues);
    requestDetailsDrawer.setSnapshot(state.lastSent);
    return state.lastSent;
  }

  function preview() {
    syncLinkedParameters();
    if (document.activeElement !== requestAddressInput && !requestAddressInput.hasAttribute('aria-invalid')) {
      requestAddressInput.value = currentUrl(state);
    }
    const api = selectedApi();
    apiLinkButton.disabled = !api?.docsUrl;
    apiLinkButton.title = api?.docsUrl
      ? `打开「${api.name}」的 ${state.platformName} API 文档`
      : '请选择接口后打开对应的 API 文档';
    syncEnvironmentTheme();
  }

  function updateAddressFromInput(showError = false) {
    const value = requestAddressInput.value.trim();
    state.requestUrl = value;
    try {
      const parsed = parseRequestAddress(value, state.environments, addressAdapter.resolveEnvironment);
      if (!parsed.registered) {
        state.addressRegistered = false;
        requestAddressInput.dataset.unregistered = 'true';
        requestAddressInput.removeAttribute('aria-invalid');
        if (showError) toast('请求地址 host 尚未登记；请先在设置的地址配置中添加该环境，登记前不能发送。', { tone: 'error' });
        previewSoon();
        return true;
      }
      state.addressRegistered = true;
      delete requestAddressInput.dataset.unregistered;
      state.domain = parsed.domain;
      // A registered API may intentionally use the gateway root (e.g. VOP).
      state.suffix = normalizeSuffix(parsed.suffix || (selectedApi()?.suffix === '/' ? '/' : ''));
      if (state.manualPathTemplate) {
        try { getPathParameterFields(state.manualPathTemplate, value); }
        catch { state.manualPathTemplate = ''; }
      }
      const currentRows = parametersPanel.getQueryRows();
      const currentSignature = JSON.stringify(currentRows.map(({ key, value: rowValue, enabled }) => ({ key, value: rowValue, enabled })));
      const importedSignature = JSON.stringify(parsed.queryRows.map(({ key, value: rowValue, enabled }) => ({ key, value: rowValue, enabled })));
      if (currentSignature !== importedSignature) {
        parametersPanel.setQueryRows(parsed.queryRows);
        state.queryRows = parametersPanel.getQueryRows();
      }
      domainSelect.value = parsed.domain;
      suffixInput.value = state.suffix;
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
    state.addressRegistered = true;
    delete requestAddressInput.dataset.unregistered;
    requestAddressInput.removeAttribute('aria-invalid');
    requestAddressInput.value = currentUrl(state);
  }
  const previewSoon = debounce(preview, 80);
  const timestampTimer = setInterval(() => {
    if (!page.isConnected || !parametersPanel.refreshAutomaticValues?.()) return;
    state.headerRows = parametersPanel.getHeaderRows();
    saveHeaderSession(parametersPanel.getSystemRows());
  }, 1000);

  function updateRequestEmpty() {
    const empty = !state.body.trim();
    requestEmpty.hidden = !empty;
    if (!empty) return;

    if (hasNoRequestBody(state.method)) {
      requestEmptyTitle.textContent = `${state.method} 请求无需填写请求体`;
    } else if (selectedApi()?.requestBody === false) {
      requestEmptyTitle.textContent = platform.bodyHint || '接口配置为无请求体';
    } else if (state.apiId) {
      requestEmptyTitle.textContent = '请求报文为空';
    } else {
      requestEmptyTitle.textContent = '先选择接口或编辑请求';
    }
  }

  function syncMethodUi() {
    const noBody = hasNoRequestBody(state.method) && !platform.logicalBodyForBodyless;
    const api = selectedApi();
    methodSelect.dataset.method = state.method.toLowerCase();
    methodSelect.disabled = Boolean(api && api.supportsCustomMethod === false);
    suffixInput.disabled = Boolean(api && api.supportsCustomSuffix === false);
    bodyInput.disabled = noBody || api?.requestBody === false;
    updateRequestEmpty();
  }

  function loadDraftIntoFields({ resetPathParameters = false } = {}) {
    const api = selectedApi();
    const draft = state.drafts[state.apiId || '__general__'] || null;
    const overrides = draft?.overrides || draft || {};
    state.method = api?.supportsCustomMethod === false ? api.method : (overrides.method ?? api?.method ?? 'POST');
    const resetDynamicAddress = resetPathParameters && api && hasPathParameters(api.suffix);
    state.suffix = normalizeSuffix(resetDynamicAddress || api?.supportsCustomSuffix === false
      ? api.suffix : (overrides.suffix ?? api?.suffix ?? ''));
    state.body = api?.requestBody === false || (resetPathParameters && api?.resetBodyOnSelect === true)
      ? '' : (overrides.body ?? '');
    parametersPanel.setConfiguration?.(state.apiId, true);
    state.headerRows = parametersPanel.getHeaderRows();
    state.queryRows = parametersPanel.getQueryRows();
    apiSelect.value = state.apiId;
    methodSelect.value = state.method || '';
    suffixInput.value = state.suffix;
    bodyInput.value = state.body;
    syncMethodUi();
  }

  function saveDraft() {
    const id = state.apiId || '__general__';
    const api = selectedApi();
    if (!api) {
      state.drafts[id] = { overrides: { method: state.method, suffix: state.suffix, body: state.body } };
      return;
    }
    const overrides = {};
    if (api.supportsCustomMethod !== false && state.method !== api.method) overrides.method = state.method;
    if (api.supportsCustomSuffix !== false && state.suffix !== api.suffix) overrides.suffix = state.suffix;
    if (api.requestBody !== false && state.body) overrides.body = state.body;
    if (Object.keys(overrides).length) state.drafts[id] = { overrides };
    else delete state.drafts[id];
  }

  function persistJos() {
    const persistentDrafts = Object.fromEntries(Object.entries(state.drafts).map(([key, draft]) => [key, {
      overrides: { ...(draft?.overrides || {}) }
    }]));
    store.setSettings({
      jos: {
        api: state.apiId,
        apiSelected: Boolean(state.apiId),
        domain: state.domain,
        domainSelected: true,
        identity: undefined,
        timestampMode: undefined,
        timestamp: undefined,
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
    const environment = state.environments.find((item) => item.id === state.domain);
    page.dataset.environment = environment?.production === true ? 'prod' : 'pre';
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
    const environment = state.environments.find((item) => item.id === state.domain);
    if (environment?.production !== true) return true;
    return confirmDialog({
      title: '确认发送到正式环境？',
      description: `目标地址：${currentUrl(state)}。${api ? `接口：${api.name}。` : '当前为通用请求模式。'}正式环境可能产生真实运单、费用或其他业务影响，请确认凭据、方法、后缀和请求报文均正确。`,
      confirmText: '确认发送',
      cancelText: '取消发送',
      danger: true
    });
  }

  /* ---------------- 交互 ---------------- */
  function clearResetBodyDraft(api) {
    if (api?.resetBodyOnSelect !== true) return;
    state.drafts[api.id] ||= { overrides: {} };
    // An explicit empty string replaces the old body during nested settings merges.
    state.drafts[api.id].overrides.body = '';
  }

  apiSelect.addEventListener('change', () => {
    saveDraft();
    state.manualPathTemplate = '';
    state.apiId = apiSelect.value;
    loadDraftIntoFields({ resetPathParameters: true });
    saveDraft();
    const api = selectedApi();
    if (api && hasPathParameters(api.suffix)) {
      // Settings patches merge nested drafts, so explicitly replace any previous concrete suffix.
      state.drafts[api.id] ||= { overrides: {} };
      state.drafts[api.id].overrides.suffix = state.suffix;
    }
    clearResetBodyDraft(api);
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
    state.suffix = normalizeSuffix(suffixInput.value);
    if (suffixInput.value !== state.suffix) suffixInput.value = state.suffix;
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
    if (hasNoRequestBody(state.method) || api.requestBody === false) {
      void confirmDialog({
        title: `${state.method} 接口无请求体`,
        description: hasNoRequestBody(state.method)
          ? '当前请求方法不会发送请求体，签名串也不包含 body。请根据接口文档填写请求后缀或查询参数。'
          : '当前接口配置为不发送请求体。请检查该接口的地址配置或根据接口文档填写请求参数。',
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

  function handleResetApiDefaults() {
    const api = selectedApi();
    if (!api) {
      apiSelect.focus();
      toast('请先选择接口', { tone: 'warning' });
      return;
    }
    delete state.drafts[api.id];
    clearResetBodyDraft(api);
    state.method = api.method;
    state.suffix = normalizeSuffix(api.suffix);
    state.manualPathTemplate = '';
    state.body = '';
    state.requestUrl = '';
    state.addressRegistered = true;
    methodSelect.value = state.method;
    suffixInput.value = state.suffix;
    bodyInput.value = '';
    syncMethodUi();
    refreshAddressFromParts();
    persistJos();
    preview();
    toast(`已恢复「${api.name}」的配置默认值`, { tone: 'success' });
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
    const fieldIds = parameterAdapter.getAuthorizationFieldIds(validParameterConfig);
    const values = platform.authorization.readValues(parametersPanel.getSystemRows());
    const missing = platform.authorization.findMissing(values, fieldIds);
    if (missing) {
      toast(`请先填写 ${missing.key}`, { tone: 'error' });
      parametersPanel.focusSystem(missing.id);
      return;
    }

    try {
      const result = await store.saveCredentialHistory(platform.authorization.toHistory(values), fieldIds);
      if (result?.status === 'duplicate') {
        toast('相同授权参数组合已保存；原记录未覆盖', { tone: 'warning' });
        return;
      }
      toast('授权参数已加密保存到本机', { tone: 'success' });
    } catch (error) {
      toast(error?.message || '授权参数保存失败', { tone: 'error', duration: 3600 });
    }
  }

  function showAuthorizationHistory() {
    authorizationHistoryDialog.open(store.credentialHistory);
  }

  async function restoreAuthorization(record) {
    const values = platform.authorization.fromHistory(record);
    parametersPanel.replaceSystemValues({ ...platform.authorization.toSystemValues(values), identity: state.identity });
    state.authorizationValues = values;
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
    if (state.sending || pathPromptPending) return;
    if (!updateAddressFromInput(false)) {
      toast('请求地址无效，请输入完整的 HTTPS 地址。', { tone: 'error' });
      return;
    }
    if (!state.addressRegistered) {
      toast('该 host 未登记到平台环境配置，当前请求已阻止发送。', { tone: 'error' });
      return;
    }
    try {
      extractPathParameters(currentPathTemplate(), currentUrlBase(state));
    } catch (error) {
      try {
        const template = currentPathTemplate(true);
        if (getPathParameterFields(template, currentUrl(state)).length) {
          pathPromptPending = true;
          const address = await pathParametersDialog.open({ template, url: currentUrl(state) });
          if (disposed) return;
          if (address) {
            state.manualPathTemplate = template;
            requestAddressInput.value = displayPathPlaceholders(address);
            updateAddressFromInput(false);
            preview();
          }
          return;
        }
      } catch {
        // A malformed or ambiguous template still needs the existing address error.
      } finally {
        pathPromptPending = false;
      }
      await confirmDialog({
        title: '路径参数未填写或地址不匹配', description: error.message,
        confirmText: '返回修改', cancelText: '关闭'
      });
      requestAddressInput.focus();
      return;
    }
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
    if (api?.requestBodyRequired === true && requestBodyEnabled() && !state.body.trim()) {
      toast('该接口配置要求请求报文，请先填写报文或点击示例。', { tone: 'error' });
      bodyInput.focus();
      return;
    }
    if (!(await confirmProductionRequest(api))) return;
    parametersPanel.refreshAutomaticValues?.();
    const requestPayload = createRequestPayload();
    if (!requestPayload) return;
    const { method, body } = requestPayload;
    const requestContext = { apiId: state.apiId, apiName: api?.name || '通用请求' };
    const url = currentUrl(state);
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
      const response = await sendRequest(requestPayload);
      const sentSnapshot = response.requestSnapshot || null;
      if (sentSnapshot) recordLastSent(sentSnapshot);

      const text = response.body || '';
      if (sentSnapshot) {
        state.lastSent = { ...sentSnapshot, responseBody: text, response: createHistorySnapshot(sentSnapshot, response).response };
        requestDetailsDrawer.setSnapshot(state.lastSent);
      }
      const actualUrl = sentSnapshot?.url || url;
      const actualBody = sentSnapshot?.body ?? body;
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

      const errors = response.error?.message
        ? [{ message: response.error.message }]
        : parseErrorList(text);
      renderErrors(errors);
      renderResponseHeaders(state.responseHeaders);

      if (response.error?.message) {
        state.view = 'error';
        responseBody.hidden = false;
        responseBody.classList.add('is-error');
        responseBody.innerHTML = `<span class="response-error">${escapeHtml('发送失败：' + response.error.message)}</span>`;
        syncResponseVisibility();
      } else {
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
      }

      void store.addHistory({
        ...requestContext,
        method,
        url: stripUrlQuery(actualUrl),
        status: response.status,
        ok: response.status >= 200 && response.status < 300,
        ms: response.ms,
        size,
        body: actualBody,
        error: response.error?.message || errors[0]?.message || '',
        snapshot: createHistorySnapshot(sentSnapshot, response)
      }).then(reportHistorySave);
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
        ...requestContext,
        method,
        url: stripUrlQuery(url),
        status: 0,
        ok: false,
        ms: 0,
        size: 0,
        body,
        error: message
      }).then(reportHistorySave);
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

  function reportHistorySave(record) {
    if (record.persistenceError) toast(`完整请求历史未保存：${record.persistenceError}`, { tone: 'warning', duration: 6000 });
  }

  async function showHistory(entry) {
    const token = ++historyViewToken;
    try {
      const snapshot = await store.getHistorySnapshot(entry);
      if (!disposed && token === historyViewToken) historyDetailsDrawer.open(historyDetailSnapshot(entry, snapshot));
    } catch (error) {
      if (disposed || token !== historyViewToken) return;
      historyDetailsDrawer.open(historyDetailSnapshot(entry, null));
      toast(`完整历史读取失败：${error.message}，当前展示已保存的摘要`, { tone: 'warning' });
    }
  }

  async function clearHistory() {
    const confirmed = await confirmDialog({
      title: '清空请求历史？',
      description: '会删除本机保存的请求历史和对应快照，不影响当前编辑的报文草稿。此操作不可撤销。',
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
  state.headerRows = parametersPanel.getHeaderRows();
  state.queryRows = parametersPanel.getQueryRows();
  saveHeaderSession(parametersPanel.getSystemRows());
  parametersPanel.refreshAutomaticValues();
  syncResponseVisibility();
  syncEnvironmentTheme();
  preview();

  // 冒烟测试/截图用：直接渲染一条固定响应，避免依赖真实网关与凭据。
  if (new URLSearchParams(location.search).has('smoke')) {
    page.__setDemoCredentials = () => {
      parametersPanel.replaceSystemValues({ token: 'smoke-token', appKey: 'smoke-app-key', secret: 'smoke-secret', identity: 'vender' });
    };
    page.__getConfiguredHeaderRows = () => parametersPanel.getHeaderRows();
    page.__getConfiguredQueryRows = () => parametersPanel.getQueryRows();
    page.__renderDemoRequest = () => {
      parametersPanel.replaceSystemValues({ token: 'smoke-token', appKey: 'smoke-app-key', secret: 'smoke-secret', identity: 'vender' });
      state.method = 'GET';
      methodSelect.value = 'GET';
      syncMethodUi();
      state.queryRows = [{ id: 'smoke-query', key: 'scopeSet', value: 'carrier', enabled: true }];
      parametersPanel.setQueryRows(state.queryRows);
      preview();
      const sentAt = Date.now();
      return recordLastSent({
        method: 'GET',
        url: currentUrl(state),
        headers: {
          'X-JOS-Access-Token': 'smoke-token',
          'X-JOS-App-Key': 'smoke-app-key',
          'X-JOS-Timestamp': String(sentAt),
          'X-JOS-Sign': 'SMOKE-SIGN',
          'X-JOS-Sign-Method': 'md5',
          'X-JOS-Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json'
        },
        queryParams: [{ key: 'scopeSet', value: 'carrier' }],
        sign: 'SMOKE-SIGN',
        sortedEntries: [
          { key: 'X-JOS-Access-Token', value: 'smoke-token', source: 'header' },
          { key: 'X-JOS-App-Key', value: 'smoke-app-key', source: 'header' },
          { key: 'X-JOS-App-Secret', value: 'smoke-secret', source: 'header' },
          { key: 'scopeSet', value: 'carrier', source: 'query' }
        ],
        body: '',
        secret: 'smoke-secret',
        sentAt,
        signString: 'X-JOS-Access-Token=smoke-token&X-JOS-App-Key=smoke-app-key&X-JOS-App-Secret=smoke-secret&scopeSet=carrier',
        responseBody: ''
      });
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

  const cleanup = () => {
    disposed = true;
    document.removeEventListener('keydown', onPayloadKeyDown);
    historyViewToken += 1;
    clearInterval(timestampTimer);
    previewSoon.cancel();
    persistJosSoon.cancel();
    saveDraft();
    saveHeaderSession(parametersPanel.getSystemRows());
    persistJos();
    pageSearchController.destroy();
    responseKeyMenu.destroy();
    parametersPanel.destroy();
    requestDetailsDrawer.destroy();
    historyDetailsDrawer.destroy();
    pathParametersDialog.destroy();
    authorizationHistoryDialog.destroy();
    historyDialog.destroy();
  };
  cleanup.deactivate = () => {
    responseKeyMenu.close();
    historyViewToken += 1;
    requestDetailsDrawer.close();
    historyDetailsDrawer.close();
    historyDialog.close();
    authorizationHistoryDialog.close();
    pathParametersDialog.destroy();
  };
  cleanup.activate = () => {
    const latest = store.settings.jos || {};
    const key = JSON.stringify([latest.addressConfig, latest.parameterConfig]);
    if (key === configKey) return;
    const nextAddress = latest.addressConfig || addressAdapter.default;
    const nextParameters = latest.parameterConfig || parameterAdapter.default;
    addressAdapter.validate(nextAddress);
    parameterAdapter.validate(nextParameters);
    validParameterConfig = nextParameters;
    state.addressConfig = nextAddress;
    state.apis = addressAdapter.getApis(nextAddress, platformId);
    state.environments = addressAdapter.getEnvironments(nextAddress, platformId);
    apiSelect.replaceChildren(h('option', { value: '', text: '' }), ...state.apis.map((api) => h('option', { value: api.id, text: `${api.name}（${api.apiName}）` })));
    apiSelect.value = state.apiId;
    domainSelect.replaceChildren(...state.environments.map((domain) => h('option', { value: domain.id, text: `${domain.label} · ${new URL(domain.url).host}` })));
    domainSelect.value = state.domain;
    parametersPanel.updateConfig(nextParameters);
    configKey = key;
    preview();
  };
  cleanup.isSending = () => state.sending;
  cleanup.hasWork = () => Boolean(state.apiId || state.suffix || state.body || state.hasResponse || Object.values(state.authorizationValues).some(Boolean) || state.queryRows.some((row) => row.kind === 'custom' && (row.key || row.value)) || state.headerRows.some((row) => row.kind === 'custom' && (row.key || row.value)));
  return cleanup;
}
