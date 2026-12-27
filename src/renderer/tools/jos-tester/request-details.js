import { h, clear } from '../../core/dom.js';
import { copyText } from '../../core/clipboard.js';
import { icon } from '../../core/icons.js';

const SOURCE_LABELS = {
  header: '请求头',
  query: 'Query 参数',
  path: '路径参数',
  body: '请求报文',
  form: '表单参数',
  json: 'JSON 字段'
};

function formatTime(value) {
  const date = new Date(Number(value));
  if (!Number.isFinite(date.getTime())) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(date);
}

function compactBody(value) {
  if (value == null) return '';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  const text = String(value);
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    if (/^\s*</.test(text)) return text.replace(/>\s+</g, '><').trim();
    return text;
  }
}

function buildCurl(snapshot) {
  const quote = (value) => String(value ?? '').replace(/'/g, `'\\''`);
  const lines = [`curl --location --request ${snapshot.method || 'GET'} '${quote(snapshot.url)}' \\`];
  for (const [key, value] of Object.entries(snapshot.headers || {})) {
    lines.push(`  --header '${quote(key)}: ${quote(value)}' \\`);
  }
  if (snapshot.body) {
    lines.push(`  --data '${quote(snapshot.body)}'`);
  } else {
    lines[lines.length - 1] = lines[lines.length - 1].slice(0, -2);
  }
  return lines.join('\n');
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function createRequestDetailsDrawer({ signatureInfo = {}, historyMode = false } = {}) {
  const signatureAlgorithm = String(signatureInfo.algorithm || '平台签名规则');
  const signatureHeader = String(signatureInfo.header || '签名值');
  const mask = h('div', { class: 'drawer-mask' });
  const content = h('div', { class: 'request-details__content' });
  const sections = new Map();

  function createSection(id, title, expanded = false) {
    const details = h('details', {
      class: 'request-details__section',
      open: expanded,
      'data-section': id
    });
    const panel = h('div', { class: 'request-details__panel' });
    details.append(
      h('summary', { class: 'request-details__summary' },
        h('span', { class: 'request-details__chevron' }, icon('chevron-right', 14)),
        h('span', { text: title })
      ),
      panel
    );
    sections.set(id, panel);
    content.appendChild(details);
    return details;
  }

  const curlDetails = h('details', {
    class: 'request-details__section',
    'data-section': 'curl'
  });
  const curlPanel = h('div', { class: 'request-details__panel' });
  const curlCode = h('pre', { class: 'request-details__code request-details__curl' });
  const curlCopy = h('button', {
    class: 'btn btn--sm request-details__copy',
    type: 'button',
    onclick: () => copyText(currentSnapshot?.curl || '', 'cURL 命令已复制')
  }, icon('copy', 13), h('span', { text: '复制 cURL' }));
  curlDetails.append(
    h('summary', { class: 'request-details__summary' },
      h('span', { class: 'request-details__chevron' }, icon('chevron-right', 14)),
      h('span', { text: 'cURL' })
    ),
    curlPanel
  );
  curlPanel.append(h('div', { class: 'request-details__actions' }, curlCopy), curlCode);
  sections.set('curl', curlPanel);
  content.appendChild(curlDetails);

  createSection('url', '实际请求地址', true);
  createSection('headers', '实际请求头', true);
  createSection('params', '请求参数', true);
  createSection('signature', '签名逻辑', true);
  // Reorder the sections to the requested vertical sequence.
  content.insertBefore(sections.get('url').parentElement, curlDetails);
  content.insertBefore(sections.get('headers').parentElement, curlDetails);
  content.insertBefore(sections.get('params').parentElement, curlDetails);
  content.insertBefore(sections.get('signature').parentElement, curlDetails);
  createSection('request-body', '压缩版请求报文');
  createSection('response-body', '压缩版响应报文');
  createSection('response-info', '响应状态与响应头', true);

  const searchInput = h('input', {
    class: 'request-details__search-input',
    type: 'search',
    placeholder: '搜索请求详情…',
    autocomplete: 'off',
    'aria-label': '搜索请求详情',
    'data-testid': 'request-details-search-input'
  });
  const searchCount = h('span', {
    class: 'request-details__search-count',
    'aria-live': 'polite',
    'data-testid': 'request-details-search-count',
    text: '输入搜索词'
  });
  const previousMatchButton = h('button', {
    class: 'request-details__search-button',
    type: 'button',
    title: '上一个匹配项（Shift+Enter）',
    'aria-label': '上一个匹配项',
    disabled: true,
    'data-testid': 'request-details-search-previous',
    onclick: () => navigateMatch(activeMatch - 1)
  }, '上一个');
  const nextMatchButton = h('button', {
    class: 'request-details__search-button',
    type: 'button',
    title: '下一个匹配项（Enter）',
    'aria-label': '下一个匹配项',
    disabled: true,
    'data-testid': 'request-details-search-next',
    onclick: () => navigateMatch(activeMatch + 1)
  }, '下一个');
  const closeSearchButton = h('button', {
    class: 'icon-btn',
    type: 'button',
    title: '关闭搜索（Esc）',
    'aria-label': '关闭搜索',
    onclick: () => closeSearch()
  }, icon('close', 14));
  const searchBar = h('div', {
    class: 'request-details__search',
    hidden: true,
    'data-testid': 'request-details-search'
  },
    h('label', { class: 'request-details__search-field' },
      icon('search', 15),
      searchInput
    ),
    searchCount,
    previousMatchButton,
    nextMatchButton,
    closeSearchButton
  );
  content.prepend(searchBar);

  const drawer = h(
    'aside',
    { class: 'drawer request-details', 'aria-hidden': 'true', 'aria-label': historyMode ? '历史请求详情' : '请求详情', 'data-testid': historyMode ? 'jos-history-details' : 'jos-request-details' },
    h(
      'div',
      { class: 'drawer__head' },
      h('div', {},
        h('h2', { text: historyMode ? '历史请求详情' : '请求详情' }),
        h('p', { text: historyMode ? '只读查看当次请求与响应，不会回填当前编辑界面。旧记录缺失的内容显示为未记录。' : '查看最近一次发送请求的快照。快照仅保留在当前内存中。' })
      ),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: () => close() }, icon('close', 17))
    ),
    h('div', { class: 'request-details__body' }, content)
  );
  document.body.append(mask, drawer);

  let isOpen = false;
  let currentSnapshot = null;
  let searchOpen = false;
  let searchTerm = '';
  let matches = [];
  let activeMatch = -1;

  function clearSearchHighlights() {
    for (const mark of content.querySelectorAll('mark.request-details__match')) {
      const parent = mark.parentNode;
      mark.replaceWith(document.createTextNode(mark.textContent || ''));
      parent?.normalize();
    }
    matches = [];
    activeMatch = -1;
  }

  function syncSearchCount() {
    searchCount.textContent = matches.length
      ? `${activeMatch + 1} / ${matches.length}`
      : searchTerm ? '0 / 0' : '输入搜索词';
    previousMatchButton.disabled = matches.length === 0;
    nextMatchButton.disabled = matches.length === 0;
  }

  function navigateMatch(index) {
    if (!matches.length) return;
    activeMatch = (index + matches.length) % matches.length;
    matches.forEach((mark, matchIndex) => mark.classList.toggle('is-current', matchIndex === activeMatch));
    const match = matches[activeMatch];
    const details = match.closest('details');
    if (details) details.open = true;
    syncSearchCount();
    requestAnimationFrame(() => match.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }

  function updateSearch(value = searchInput.value) {
    const previousIndex = activeMatch;
    clearSearchHighlights();
    searchTerm = String(value ?? '').trim();
    if (!searchTerm) {
      syncSearchCount();
      return;
    }

    const needle = searchTerm.toLocaleLowerCase();
    const textNodes = [];
    for (const panel of content.querySelectorAll('.request-details__panel')) {
      const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.nodeValue && node.nodeValue.trim()) textNodes.push(node);
      }
    }

    for (const node of textNodes) {
      const source = node.nodeValue;
      const lower = source.toLocaleLowerCase();
      let cursor = 0;
      let index = lower.indexOf(needle, cursor);
      if (index < 0) continue;
      const fragment = document.createDocumentFragment();
      while (index >= 0) {
        if (index > cursor) fragment.appendChild(document.createTextNode(source.slice(cursor, index)));
        const mark = h('mark', {
          class: 'request-details__match',
          text: source.slice(index, index + searchTerm.length)
        });
        fragment.appendChild(mark);
        matches.push(mark);
        cursor = index + searchTerm.length;
        index = lower.indexOf(needle, cursor);
      }
      if (cursor < source.length) fragment.appendChild(document.createTextNode(source.slice(cursor)));
      node.parentNode?.replaceChild(fragment, node);
    }

    if (matches.length) activeMatch = Math.min(Math.max(previousIndex, 0), matches.length - 1);
    syncSearchCount();
    if (matches.length) navigateMatch(activeMatch);
  }

  function openSearch() {
    searchOpen = true;
    searchBar.hidden = false;
    requestAnimationFrame(() => {
      searchInput.focus();
      searchInput.select();
    });
  }

  function closeSearch({ restoreFocus = true } = {}) {
    if (!searchOpen && searchBar.hidden) return;
    searchOpen = false;
    searchBar.hidden = true;
    searchInput.value = '';
    clearSearchHighlights();
    searchTerm = '';
    syncSearchCount();
    if (restoreFocus) drawer.querySelector('.request-details__summary')?.focus();
  }

  searchInput.addEventListener('input', () => updateSearch(searchInput.value));
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      navigateMatch(activeMatch + (event.shiftKey ? -1 : 1));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
    }
  });

  function renderTable(entries) {
    const table = h('div', { class: 'request-details__table' });
    for (const [key, rawValue] of entries) {
      const value = String(rawValue ?? '');
      table.appendChild(h('div', { class: 'request-details__row' },
        h('code', { class: 'request-details__key', text: key }),
        h('code', { class: 'request-details__value', text: value || '（空）', title: value })
      ));
    }
    if (!entries.length) table.appendChild(h('p', { class: 'request-details__empty', text: '没有发送此类参数。' }));
    return table;
  }

  function renderBody(panel, value, emptyText) {
    clear(panel);
    if (!currentSnapshot) {
      panel.appendChild(h('p', { class: 'request-details__empty', text: '发送请求后，此处会显示当次快照。' }));
      return;
    }
    const text = compactBody(value);
    panel.appendChild(h('pre', {
      class: 'request-details__code',
      text: text || emptyText
    }));
  }

  function render() {
    const urlPanel = sections.get('url');
    const headersPanel = sections.get('headers');
    const paramsPanel = sections.get('params');
    const signaturePanel = sections.get('signature');
    const requestBodyPanel = sections.get('request-body');
    const responseBodyPanel = sections.get('response-body');
    const curlPanel = sections.get('curl');
    const responseInfoPanel = sections.get('response-info');
    clear(responseInfoPanel);

    for (const panel of [urlPanel, headersPanel, paramsPanel, signaturePanel, requestBodyPanel, responseBodyPanel]) clear(panel);
    curlPanel.querySelector('.request-details__curl').textContent = currentSnapshot?.curl || '';
    curlCopy.disabled = !currentSnapshot?.curl;

    if (!currentSnapshot) {
      for (const panel of [urlPanel, headersPanel, paramsPanel, signaturePanel, curlPanel]) {
        panel.appendChild(h('p', { class: 'request-details__empty', text: '发送请求后，此处会显示当次快照。' }));
      }
      renderBody(requestBodyPanel, '', '（空请求体）');
      renderBody(responseBodyPanel, '', '（尚无响应体）');
      updateSearch(searchInput.value);
      return;
    }

    const missing = (field) => currentSnapshot.history && !currentSnapshot.recordedFields?.includes(field);
    const unavailable = (panel) => panel.appendChild(h('p', { class: 'request-details__empty', text: '未记录' }));
    if (currentSnapshot.urlTemplate) urlPanel.appendChild(h('p', { class: 'request-details__note', text: `地址模板：${currentSnapshot.urlTemplate}` }));

    urlPanel.appendChild(h('pre', {
      class: 'request-details__code request-details__url',
      'data-testid': 'jos-request-details-url',
      text: currentSnapshot.url || '（空）'
    }));
    headersPanel.append(
      h('p', {
        class: 'request-details__note',
        text: `${currentSnapshot.method || '请求'} · ${formatTime(currentSnapshot.sentAt)}`
      }),
      ...(missing('headers') ? [] : [renderTable(Object.entries(currentSnapshot.headers || {}))])
    );
    if (missing('headers')) unavailable(headersPanel);
    paramsPanel.append(
      h('h4', { text: '路径参数' })
    );
    if (missing('pathParams')) unavailable(paramsPanel);
    else paramsPanel.appendChild(renderTable(currentSnapshot.pathParams.map(({ key, value }) => [key, value])));
    paramsPanel.appendChild(h('h4', { text: 'Query 参数' }));
    if (missing('queryParams')) unavailable(paramsPanel);
    else paramsPanel.appendChild(renderTable(currentSnapshot.queryParams.map(({ key, value }) => [key, value])));
    if (currentSnapshot.formParams?.length) {
      paramsPanel.appendChild(h('h4', { text: '表单参数' }));
      paramsPanel.appendChild(renderTable(currentSnapshot.formParams.map(({ key, value }) => [key, value])));
    }

    const entries = currentSnapshot.sortedEntries;
    signaturePanel.append(
      h('div', { class: 'request-details__sign' },
        h('span', { text: '算法' }), h('code', { text: currentSnapshot.algorithm || signatureAlgorithm }),
        h('span', { text: signatureHeader }), h('code', { class: 'request-details__sign-value', text: currentSnapshot.sign || '—' })
      ),
      h('h4', { text: '排序后的签名参数' }),
      renderTable(entries.map(({ key, value, source }) => [`${key} · ${SOURCE_LABELS[source] || source || ''}`, value])),
      h('h4', { text: '签名拼接原文' }),
      h('pre', { class: 'request-details__code request-details__canonical', text: currentSnapshot.signString || '—' })
    );

    renderBody(requestBodyPanel, currentSnapshot.body, '（空请求体）');
    renderBody(responseBodyPanel, currentSnapshot.responseBody, '（尚无响应体）');
    if (missing('body')) { clear(requestBodyPanel); unavailable(requestBodyPanel); }
    if (currentSnapshot.history && !Object.hasOwn(currentSnapshot.response || {}, 'body')) { clear(responseBodyPanel); unavailable(responseBodyPanel); }
    if (missing('sortedEntries')) { clear(signaturePanel); unavailable(signaturePanel); }
    const response = currentSnapshot.response;
    if (response) {
      responseInfoPanel.appendChild(renderTable([
        ['状态码', response.status === 0 ? '0 · 网络失败' : response.status ?? '未记录'],
        ['耗时', response.ms === undefined ? '未记录' : `${response.ms} ms`],
        ...(response.finalUrl ? [['最终地址', response.finalUrl]] : []),
        ...(response.error ? [['错误信息', response.error]] : [])
      ]));
      responseInfoPanel.appendChild(h('h4', { text: '响应头' }));
      if (response.headers) responseInfoPanel.appendChild(renderTable(Object.entries(response.headers)));
      else unavailable(responseInfoPanel);
    } else unavailable(responseInfoPanel);
    if (currentSnapshot.history && !currentSnapshot.curl) curlCode.textContent = '未记录';
    updateSearch(searchInput.value);
  }

  function setSnapshot(snapshot) {
    if (!isRecord(snapshot)) {
      currentSnapshot = null;
    } else {
      const responseOnly = currentSnapshot && Object.hasOwn(snapshot, 'responseBody') &&
        !['headers', 'queryParams', 'sign', 'signString', 'sortedEntries', 'body', 'url', 'method', 'sentAt', 'curl']
          .some((key) => Object.hasOwn(snapshot, key));
      const source = responseOnly ? { ...currentSnapshot, ...snapshot } : snapshot;
      currentSnapshot = {
        ...structuredClone(source),
        headers: isRecord(source.headers) ? { ...source.headers } : {},
        pathParams: Array.isArray(source.pathParams) ? source.pathParams.map((entry) => ({ ...entry })) : [],
        queryParams: Array.isArray(source.queryParams) ? source.queryParams.map((entry) => ({ ...entry })) : [],
        sign: source.sign ?? '',
        signString: source.signString ?? '',
        sortedEntries: Array.isArray(source.sortedEntries) ? source.sortedEntries.map((entry) => ({ ...entry })) : [],
        body: source.body ?? '',
        url: source.url ?? '',
        method: source.method ?? '',
        sentAt: source.sentAt,
        curl: source.curl == null ? (source.history ? '' : buildCurl(source)) : String(source.curl),
        responseBody: source.responseBody ?? ''
      };
    }
    render();
  }

  function open(snapshot = currentSnapshot) {
    if (snapshot !== currentSnapshot) setSnapshot(snapshot);
    isOpen = true;
    drawer.classList.add('is-open');
    mask.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      if (!searchOpen) drawer.querySelector('.request-details__summary')?.focus();
    }, 80);
  }

  function close() {
    isOpen = false;
    closeSearch({ restoreFocus: false });
    drawer.classList.remove('is-open');
    mask.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
  }

  mask.addEventListener('click', close);
  function onKeyDown(event) {
    if (!isOpen) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      openSearch();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (searchOpen) closeSearch();
      else close();
    }
  }
  document.addEventListener('keydown', onKeyDown);
  render();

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
