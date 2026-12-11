import { sleep } from '../core/format.js';
import { getVisibleTools } from '../core/registry.js';
import { APIS, DOMAINS } from '../tools/jos-tester/apis.js';

const REQUIRED_SP_API_IDS = [
  'postWaybill',
  'batchPostWaybillPrintData',
  'listContractCarrierOutlets',
  'listCarriers',
  'listPrintTemplates'
];

/**
 * 渲染进程冒烟测试：只在 app://bundle/index.html?smoke=1 时加载。
 * 主进程负责截图、写入 smoke-report.json 并用退出码表达结果。
 */
export async function runSmoke({ store, router, errors, version, appInfo }) {
  const results = [];
  const initialSettings = structuredClone(store.settings);
  const initialHistory = structuredClone(store.history);
  const record = (name, ok, detail = '') => {
    results.push({ name, ok: Boolean(ok), detail: String(detail) });
    console.log(`[smoke] ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  };
  const findButton = (text) => Array.from(document.querySelectorAll('button')).find((button) => button.textContent.includes(text));
  const clickTool = async (id) => {
    const link = document.querySelector(`.nav-item[data-tool="${id}"]`);
    if (link) link.click();
    else router.go(id);
    await sleep(280);
  };
  const capture = async (name) => {
    document.getElementById('boot')?.remove();
    for (const toastNode of document.querySelectorAll('.toast')) toastNode.remove();
    await sleep(260);
    try {
      await window.toolbox.smoke.capture(name);
    } catch (error) {
      console.error('[smoke] 截图失败', error);
    }
  };

  try {
    await sleep(700);
    record('版本号已注入', /^\d+\.\d+\.\d+/.test(version), version);
    record('工具注册表可用', getVisibleTools().length >= 4, `${getVisibleTools().length} 个可见工具`);
    record('侧栏菜单渲染', document.querySelectorAll('.nav-item').length >= 4, `${document.querySelectorAll('.nav-item').length} 个菜单项`);

    await clickTool('home');
    record('首页路由', Boolean(document.querySelector('.home-page')));
    record('首页工具卡片', document.querySelectorAll('.tool-card').length >= 3, `${document.querySelectorAll('.tool-card').length} 张`);
    await capture('home');

    await clickTool('jos-tester');
    record('京东 SP-API 平台挂载', Boolean(document.querySelector('.jos-page')));
    const josPage = document.querySelector('.jos-page');

    const apiSelect = document.querySelector('[data-testid="jos-api"]');
    const apiOptions = Array.from(apiSelect?.options || []);
    const apiIds = new Set(apiOptions.map((option) => option.value).filter(Boolean));
    const missingRequiredApis = REQUIRED_SP_API_IDS.filter((id) => !apiIds.has(id));
    record(
      'SP-API 接口目录',
      apiIds.size === APIS.length && missingRequiredApis.length === 0 && APIS.length >= REQUIRED_SP_API_IDS.length,
      `${apiIds.size} 个已注册接口${missingRequiredApis.length ? `，缺少 ${missingRequiredApis.join(', ')}` : ''}`
    );
    record(
      '接口默认空选择',
      apiSelect?.value === '' && apiOptions[0]?.textContent.trim() === '',
      apiSelect?.value || '空'
    );

    const domainSelect = document.querySelector('[data-testid="jos-domain"]');
    const suffix = document.querySelector('[data-testid="jos-suffix"]');
    const selectedDomain = DOMAINS[domainSelect?.value];
    record('已选择有效环境', Boolean(selectedDomain), domainSelect?.value || '未找到环境选择');
    record('请求后缀默认为空', suffix?.value === '', suffix?.value || '空');
    record(
      '空后缀地址预览',
      document.querySelector('[data-testid="jos-request-url"]')?.value === selectedDomain?.url,
      document.querySelector('[data-testid="jos-request-url"]')?.value || '未找到请求地址'
    );
    await capture('jos-tester-default');

    // 空选择是回归检查；后续交互需要先显式选择一个接口。
    if (apiSelect && apiIds.has('postWaybill')) {
      apiSelect.value = 'postWaybill';
      apiSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(120);
    }
    const selectedApi = APIS.find((api) => api.id === apiSelect?.value);
    // Existing per-API drafts are user data; use the catalog suffix for this address-composition check.
    if (selectedApi && suffix) {
      suffix.value = selectedApi.suffix;
      suffix.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(100);
    }
    const expectedUrl = selectedApi && domainSelect?.value
      ? `${DOMAINS[domainSelect.value].url}/${selectedApi.suffix}`
      : '';
    record('接口路径填写后地址精确匹配', Boolean(expectedUrl && suffix?.value === selectedApi?.suffix && document.querySelector('[data-testid="jos-request-url"]')?.value === expectedUrl));
    const sampleButton = document.querySelector('.jos-request-tools button[title="示例"]');
    if (sampleButton) sampleButton.click();
    await sleep(160);
    const bodyValue = document.querySelector('[data-testid="jos-body"]')?.value || '';
    record('填充示例报文', bodyValue.includes('waybillDTO'), `${bodyValue.length} 字符`);
    record('请求报文标题与编辑区', document.querySelector('.jos-page .panel__title')?.textContent === '请求报文' && bodyValue.length > 0);
    const requestFormatButton = document.querySelector('.jos-request-tools [aria-label="格式化报文"]');
    const requestCompressButton = document.querySelector('.jos-request-tools [aria-label="压缩报文"]');
    requestFormatButton?.click();
    const formattedRequestText = JSON.stringify(JSON.parse(bodyValue), null, 2);
    record('请求复制跟随格式化显示', josPage?.__getDemoCopyTexts?.().request === formattedRequestText);
    requestCompressButton?.click();
    const compressedRequestText = JSON.stringify(JSON.parse(bodyValue));
    record('请求复制跟随压缩且保留完整报文', josPage?.__getDemoCopyTexts?.().request === compressedRequestText);
    requestFormatButton?.click();

    document.querySelector('[data-testid="jos-open-credentials"]')?.click();
    await sleep(320);
    record('请求详情抽屉打开', document.querySelector('[data-testid="jos-request-details"]')?.classList.contains('is-open'));
    record('发送前不预览签名', document.querySelector('[data-row-id="system-sign"] .jos-param__readonly')?.textContent === '发送后生成');
    record('系统请求头参数行', document.querySelectorAll('.jos-params-section--headers tbody tr.is-system').length >= 7);
    record('App-Secret 默认忽略发送', document.querySelector('.jos-params-section--headers [aria-label="忽略传参：X-JOS-App-Secret"]')?.checked === true);
    record('自动时间戳行可见', Boolean(document.querySelector('[data-testid="jos-header-timestamp"]')?.readOnly && document.querySelector('[data-testid="jos-timestamp-auto"]')?.checked));
    record('发送前详情为空', document.querySelector('.request-details__empty-state')?.textContent.includes('还没有已发送的请求'));
    await capture('jos-details-empty');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(300);
    record('请求详情抽屉关闭', !document.querySelector('[data-testid="jos-request-details"]')?.classList.contains('is-open'));
    document.querySelector('[data-testid="jos-curl"]')?.click();
    await sleep(80);
    record('发送前查看 cURL 不计算签名', !document.querySelector('.jos-curl-dialog__command') && document.querySelector('[data-row-id="system-sign"] .jos-param__readonly')?.textContent === '发送后生成');

    const addHeader = document.querySelector('[data-testid="jos-headers-add"]');
    addHeader?.click();
    const customHeaderRow = document.querySelector('.jos-params-section--headers tbody tr:last-child');
    const customHeaderKey = customHeaderRow?.querySelector('.jos-param__key');
    const customHeaderValue = customHeaderRow?.querySelector('.jos-param__value');
    if (customHeaderKey) {
      customHeaderKey.value = 'X-Smoke-Header';
      customHeaderKey.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (customHeaderValue) {
      customHeaderValue.value = 'memory-only';
      customHeaderValue.dispatchEvent(new Event('input', { bubbles: true }));
    }
    record('自定义请求头新增与编辑', customHeaderKey?.value === 'X-Smoke-Header' && customHeaderValue?.value === 'memory-only');
    const customHeaderId = customHeaderRow?.dataset.rowId;
    const headerRowsBeforeMove = Array.from(document.querySelectorAll('.jos-params-section--headers tbody tr'));
    const headerIndexBeforeMove = headerRowsBeforeMove.findIndex((row) => row.dataset.rowId === customHeaderId);
    customHeaderRow?.querySelector('.jos-param__drag')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    const headerRowsAfterMove = Array.from(document.querySelectorAll('.jos-params-section--headers tbody tr'));
    const headerIndexAfterMove = headerRowsAfterMove.findIndex((row) => row.dataset.rowId === customHeaderId);
    record('请求头可调整顺序', headerIndexAfterMove === headerIndexBeforeMove - 1);

    document.querySelector('[data-testid="jos-headers-add"]')?.click();
    const deleteHeaderRow = document.querySelector('.jos-params-section--headers tbody tr:last-child');
    const deleteHeaderName = deleteHeaderRow?.querySelector('.jos-param__key');
    if (deleteHeaderName) {
      deleteHeaderName.value = 'X-Smoke-Delete';
      deleteHeaderName.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const deleteHeaderCheckbox = deleteHeaderRow?.querySelector('.jos-param__select');
    if (deleteHeaderCheckbox) {
      deleteHeaderCheckbox.checked = true;
      deleteHeaderCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-testid="jos-headers-remove"]')?.click();
    record('请求头可删除选中行', !Array.from(document.querySelectorAll('.jos-params-section--headers tbody tr')).some((row) => row.querySelector('.jos-param__key')?.value === 'X-Smoke-Delete'));

    document.querySelector('[data-testid="jos-query-add"]')?.click();
    let queryRow = document.querySelector('.jos-params-section--query tbody tr:last-child');
    let queryKey = queryRow?.querySelector('.jos-param__key');
    let queryValue = queryRow?.querySelector('.jos-param__value');
    if (queryKey) {
      queryKey.value = 'scopeSet';
      queryKey.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (queryValue) {
      queryValue.value = 'consignee info';
      queryValue.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await sleep(140);
    record('Query 参数拼接并编码', document.querySelector('[data-testid="jos-request-url"]')?.value.includes('scopeSet=consignee+info'));

    const originalApiId = apiSelect.value;
    const secondApiId = APIS.find((api) => api.id !== originalApiId)?.id;
    if (secondApiId) {
      apiSelect.value = secondApiId;
      apiSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(110);
      record('请求头跨接口共享', Array.from(document.querySelectorAll('.jos-params-section--headers .jos-param__key')).some((node) => (node.value || node.textContent) === 'X-Smoke-Header'));
      record('Query 参数按接口隔离', document.querySelectorAll('.jos-params-section--query tbody tr').length === 0);
      apiSelect.value = originalApiId;
      apiSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(110);
      record('切回接口恢复会话内 Query', document.querySelector('.jos-params-section--query .jos-param__key')?.value === 'scopeSet');
    }

    const currentRequestUrl = document.querySelector('[data-testid="jos-request-url"]')?.value || '';
    const addressInput = document.querySelector('[data-testid="jos-request-url"]');
    addressInput.value = `${DOMAINS[domainSelect.value].url}/${selectedApi?.suffix || 'sp-order/v0/carriers'}?imported=first&empty=`;
    addressInput.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(120);
    record('地址 Query 导入时替换旧行', document.querySelectorAll('.jos-params-section--query tbody tr').length === 2 && !addressInput.value.includes('scopeSet='));
    addressInput.value = `${DOMAINS[domainSelect.value].url}/${selectedApi?.suffix || 'sp-order/v0/carriers'}?dup=1&dup=2`;
    addressInput.dispatchEvent(new Event('input', { bubbles: true }));
    addressInput.dispatchEvent(new Event('change', { bubbles: true }));
    record('地址重复 Query Key 会报错', addressInput.getAttribute('aria-invalid') === 'true');
    addressInput.value = currentRequestUrl;
    addressInput.dispatchEvent(new Event('input', { bubbles: true }));

    await store.flush();
    const persistedJosText = JSON.stringify(store.settings.jos || {});
    record('自定义请求头和 Query 草稿不写本机设置', !persistedJosText.includes('X-Smoke-Header') && !persistedJosText.includes('consignee info') && !persistedJosText.includes('scopeSet'));

    const clearQueryRows = document.querySelectorAll('.jos-params-section--query tbody tr');
    clearQueryRows.forEach((row) => {
      const checkbox = row.querySelector('.jos-param__select');
      if (checkbox) {
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    document.querySelector('[data-testid="jos-query-remove"]')?.click();
    await sleep(100);

    const pageForDemo = document.querySelector('.jos-page');
    const sentDemo = pageForDemo?.__renderDemoRequest?.();
    record('发送快照包含完整签名', /^[0-9A-F]{32}$/.test(sentDemo?.sign || '') && sentDemo?.headers?.['X-JOS-Sign'] === sentDemo?.sign);
    document.querySelector('[data-testid="jos-curl"]')?.click();
    await sleep(90);
    const curlCommand = document.querySelector('.jos-curl-dialog__command')?.textContent || '';
    record('cURL 复用最近一次发送快照', curlCommand.includes(sentDemo?.url || '\u0000') && curlCommand.includes(`X-JOS-Sign: ${sentDemo?.sign || ''}`));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(170);
    document.querySelector('[data-testid="jos-open-credentials"]')?.click();
    await sleep(140);
    document.querySelector('.request-details__tabs button:nth-child(3)')?.click();
    await sleep(70);
    record('请求详情展示发送头、参数和签名', document.querySelector('.request-details__sign-value')?.textContent === sentDemo?.sign && document.querySelector('.request-details__canonical')?.textContent.includes('App-Secret'));
    record('请求详情遮罩 App-Secret', document.querySelector('.request-details__canonical')?.textContent.includes('smoke-secret') === false);
    await capture('jos-request-details');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(180);

    document.querySelector('[data-testid="jos-save-auth"]')?.click();
    await sleep(260);
    record('授权历史保存完整三项凭证', store.credentialHistory.length === 1 && store.credentialHistory[0]?.appKey === 'smoke-app-key' && store.credentialHistory[0]?.token === 'smoke-token' && store.credentialHistory[0]?.secret === 'smoke-secret');
    const secretField = document.querySelector('[data-row-id="system-secret"] .jos-param__value');
    if (secretField) {
      secretField.value = 'replacement-secret';
      secretField.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('[data-testid="jos-save-auth"]')?.click();
    await sleep(180);
    record('相同 App-Key 与 Token 不覆盖历史 Secret', store.credentialHistory.length === 1 && store.credentialHistory[0]?.secret === 'smoke-secret');
    document.querySelector('[data-testid="jos-show-auth-history"]')?.click();
    await sleep(180);
    record('历史授权树展示平台与请求头', document.querySelector('.auth-history__platform')?.textContent.includes('京东 SP-API 平台') && document.querySelector('.auth-history__section')?.textContent.includes('请求头'));
    document.querySelector('[data-testid="jos-auth-history-item"]')?.click();
    await sleep(160);
    record('选择历史授权回填原始三项', document.querySelector('[data-row-id="system-secret"] .jos-param__value')?.value === 'smoke-secret' && document.querySelector('[data-row-id="system-token"] .jos-param__value')?.value === 'smoke-token');

    record('地址预览', (document.querySelector('[data-testid="jos-request-url"]')?.value || '').startsWith(`${DOMAINS[domainSelect?.value]?.url}/`));
    await capture('jos-tester');

    const page = document.querySelector('.jos-page');
    if (page && typeof page.__renderDemoResponse === 'function') {
      page.__renderDemoResponse({
        status: 400,
        ms: 126,
        headers: {
          'content-type': 'application/json;charset=UTF-8',
          'x-jos-request-id': 'demo-2f4c9a7e',
          'content-length': '96'
        },
        body: {
          code: '99904000013',
          message: '验签失败',
          success: false,
          data: {
            emptyObject: {},
            emptyArray: [],
            primitives: [null, false, 0, '', 'line\nbreak'],
            records: [{ id: 1, nested: ['a', 'b'] }, { id: 2 }]
          },
          errorList: [{ code: '99904000013', message: '验签失败，请检查签名、Token 与时间戳' }]
        }
      });
      await sleep(160);
      record('响应渲染与错误条', document.querySelector('.jos-errors')?.children.length > 0);
      record('响应状态码', document.querySelector('[data-testid="jos-status"]')?.textContent === '400');
      const originalResponseSource = page.__getDemoResponseSource();
      const formattedResponseText = JSON.stringify(JSON.parse(originalResponseSource), null, 2);
      const responseTreeHost = document.querySelector('.jos-response-tree');
      const initialResponseRoot = responseTreeHost?.querySelector('.json-tree__node[data-json-depth="0"]');
      record('JSON 响应默认显示结构且全部展开', !responseTreeHost?.hidden && initialResponseRoot?.getAttribute('aria-expanded') === 'true');
      record('响应复制默认输出完整格式化文本', page.__getDemoCopyTexts?.().response === formattedResponseText);
      await capture('jos-response');

      document.querySelector('[data-testid="jos-response-format"]')?.click();
      await sleep(100);
      const responseTree = responseTreeHost?.querySelector('.json-tree');
      const responseRoot = responseTree?.querySelector('.json-tree__node[data-json-depth="0"]');
      const responseNested = responseTree?.querySelector('.json-tree__node[data-json-depth="2"]');
      record('响应格式化启用折叠树', Boolean(responseTree && !responseTreeHost.hidden));
      record('格式化显示不改写原始响应', page.__getDemoResponseSource() === originalResponseSource);
      record('格式化后所有层级仍默认展开', responseRoot?.dataset.jsonCount === '5' && responseNested?.getAttribute('aria-expanded') === 'true');
      record('空对象和空数组保持紧凑显示', responseTree?.querySelectorAll('.json-tree__line--empty').length === 2);
      await capture('jos-response-expanded');
      responseNested?.querySelector('.json-tree__toggle')?.click();
      record('用户可手动折叠节点并看见明细数', responseNested?.getAttribute('aria-expanded') === 'false' && responseNested.querySelector('.json-tree__summary')?.textContent === 'Array · 5 项');
      responseNested?.querySelector('.json-tree__toggle')?.click();
      record('用户可重新展开并查看明细', responseNested?.getAttribute('aria-expanded') === 'true' && responseNested.querySelectorAll('.json-tree__children > .json-tree__line--value').length > 0);
      record('折叠展开不改原始数据或复制内容', page.__getDemoResponseSource() === originalResponseSource && page.__getDemoCopyTexts?.().response === formattedResponseText);
      record('JSON 原始类型均可呈现', ['null', 'boolean', 'number', 'string'].every((kind) => responseTree?.querySelector(`.json-tree__value--${kind}`)));
      responseRoot?.querySelector('.json-tree__toggle')?.click();
      record('响应根节点可折叠并显示明细数', responseRoot?.getAttribute('aria-expanded') === 'false' && responseRoot.querySelector('.json-tree__summary')?.textContent === 'Object · 5 项');
      responseRoot?.querySelector('.json-tree__toggle')?.click();

      document.querySelector('[aria-label="压缩响应报文"]')?.click();
      await sleep(60);
      const compressedResponseText = JSON.stringify(JSON.parse(originalResponseSource));
      record('响应复制跟随压缩显示且原文不变', page.__getDemoCopyTexts?.().response === compressedResponseText && page.__getDemoResponseSource() === originalResponseSource && responseTreeHost?.hidden === true);
      document.querySelector('[data-testid="jos-response-format"]')?.click();
      await sleep(60);
      record('重新格式化后复制完整格式文本', page.__getDemoCopyTexts?.().response === formattedResponseText && page.__getDemoResponseSource() === originalResponseSource && responseTreeHost?.hidden === false);

      page.__renderDemoResponse({ status: 200, body: '<root><items><item>one</item><item>two</item></items></root>' });
      const originalXmlSource = page.__getDemoResponseSource();
      document.querySelector('[data-testid="jos-response-format"]')?.click();
      await sleep(100);
      record('XML 响应格式化复制跟随显示且不启用 JSON 树', responseTreeHost?.hidden === true && document.querySelector('.jos-response')?.textContent.includes('<root>') && page.__getDemoCopyTexts?.().response === document.querySelector('.jos-response')?.textContent && page.__getDemoResponseSource() === originalXmlSource);

      document.querySelector('[aria-label="压缩响应报文"]')?.click();
      await sleep(80);
      record('XML 响应压缩复制同步且保留原文', responseTreeHost?.hidden === true && !document.querySelector('.jos-response')?.textContent.includes('\n') && page.__getDemoCopyTexts?.().response === document.querySelector('.jos-response')?.textContent && page.__getDemoResponseSource() === originalXmlSource);

      page.__renderDemoResponse({ status: 200, body: { items: Array.from({ length: 205 }, (_, index) => ({ index })) } });
      document.querySelector('[data-testid="jos-response-format"]')?.click();
      await sleep(120);
      const wideArray = responseTreeHost?.querySelector('.json-tree__node[data-json-depth="1"][data-json-kind="array"]');
      record('宽数组默认显示全部 205 项', wideArray?.getAttribute('aria-expanded') === 'true' && wideArray?.querySelectorAll(':scope > .json-tree__children > .json-tree__node').length === 205 && !wideArray.querySelector('.json-tree__more'));
      wideArray?.querySelector('.json-tree__toggle')?.click();
      record('宽数组可手动折叠且保留总数', wideArray?.getAttribute('aria-expanded') === 'false' && wideArray.querySelector('.json-tree__summary')?.textContent === 'Array · 205 项');
      wideArray?.querySelector('.json-tree__toggle')?.click();
      record('宽数组重新展开仍显示全部明细', wideArray?.getAttribute('aria-expanded') === 'true' && wideArray.querySelectorAll(':scope > .json-tree__children > .json-tree__node').length === 205);

      const deepResponseJson = `${'{"next":'.repeat(250)}0${'}'.repeat(250)}`;
      page.__renderDemoResponse({ status: 200, body: deepResponseJson });
      document.querySelector('[data-testid="jos-response-format"]')?.click();
      await sleep(100);
      const deepTree = responseTreeHost?.querySelector('.json-tree');
      const deepestContainer = deepTree?.querySelector('.json-tree__node[data-json-depth="249"]');
      record('250 层深 JSON 默认全部展开', deepestContainer?.getAttribute('aria-expanded') === 'true' && deepTree?.querySelectorAll('.json-tree__node[aria-expanded="false"]').length === 0);

      page.__renderDemoResponse({ status: 200, body: { payload: 'x'.repeat(210 * 1024) } });
      document.querySelector('[data-testid="jos-response-format"]')?.click();
      await sleep(120);
      const largeRoot = responseTreeHost?.querySelector('.json-tree__node[data-json-depth="0"]');
      record('大响应也默认展开根节点', largeRoot?.getAttribute('aria-expanded') === 'true' && largeRoot.querySelector('.json-tree__children > .json-tree__line--value'));
      largeRoot?.querySelector('.json-tree__toggle')?.click();
      record('大响应只能由用户手动折叠', largeRoot?.getAttribute('aria-expanded') === 'false' && largeRoot.querySelector('.json-tree__summary')?.textContent === 'Object · 1 项');

      for (const [json, selector, label] of [
        ['{}', '.json-tree__line--empty', '空对象根节点'],
        ['[]', '.json-tree__line--empty', '空数组根节点'],
        ['null', '.json-tree__value--null', 'null 根节点'],
        ['"root string"', '.json-tree__value--string', '字符串根节点'],
        ['42', '.json-tree__value--number', '数字根节点']
      ]) {
        page.__renderDemoResponse({ status: 200, body: json });
        document.querySelector('[data-testid="jos-response-format"]')?.click();
        await sleep(40);
        record(`${label}格式化渲染`, Boolean(responseTreeHost?.querySelector(selector)));
      }

      page.__renderDemoResponse({ status: 200, body: '{"__proto__":{"safe":true},"<img src=x>":"literal"}' });
      document.querySelector('[data-testid="jos-response-format"]')?.click();
      await sleep(60);
      record('特殊键与标签文本安全显示', responseTreeHost?.textContent.includes('"<img src=x>"') && !responseTreeHost.querySelector('img'));
    } else {
      record('响应渲染与错误条', false, 'demo hook 不存在');
    }

    await clickTool('json-tool');
    record('JSON 工具挂载', Boolean(document.querySelector('.json-editor')));
    const editor = document.querySelector('.json-editor');
    if (editor) {
      editor.value = '{"name":"toolbox","count":2,"ok":true,"items":[null,false,{"empty":[]}]}'
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(120);
      findButton('格式化')?.click();
    }
    await sleep(180);
    record('JSON 格式化输出', document.querySelector('.json-output-tree')?.querySelector('.json-tree') && !document.querySelector('.json-output-tree')?.hidden);
    const jsonTreeRoot = document.querySelector('.json-output-tree .json-tree__node[data-json-depth="0"]');
      record('JSON 工具格式化默认展开全部层级', jsonTreeRoot?.getAttribute('aria-expanded') === 'true' && document.querySelectorAll('.json-output-tree .json-tree__node[aria-expanded="false"]').length === 0);
    jsonTreeRoot?.querySelector('.json-tree__toggle')?.click();
    record('JSON 工具输出可折叠', jsonTreeRoot?.getAttribute('aria-expanded') === 'false' && jsonTreeRoot.querySelector('.json-tree__summary')?.textContent === 'Object · 4 项');
    findButton('压缩')?.click();
    await sleep(100);
    record('压缩输出恢复纯文本模板', document.querySelector('.json-output-tree')?.hidden === true && document.querySelector('.json-output')?.textContent.includes('"name":"toolbox"'));
    await capture('json-tool');

    await clickTool('settings');
    record('设置页挂载', Boolean(document.querySelector('.settings-page')));
    record('主题选项', document.querySelectorAll('.theme-option').length === 3);
    await capture('settings');

    await clickTool('about');
    record('关于页挂载', Boolean(document.querySelector('.about-page')));
    record('版本展示', (document.querySelector('.about-hero__title')?.textContent || '').includes(version));
    await capture('about');

    router.go('jos-tester');
    await sleep(320);
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
    await capture('jos-tester-dark');
    document.documentElement.dataset.theme = 'light';
    document.documentElement.style.colorScheme = 'light';

    document.querySelector('.nav-item[data-tool="home"]')?.click();
    await sleep(280);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await sleep(260);
    record('命令面板打开', document.querySelector('.palette-overlay')?.classList.contains('is-open'));
    const paletteInput = document.querySelector('.palette__input');
    if (paletteInput) {
      paletteInput.value = 'JSON';
      paletteInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await sleep(160);
    record('命令面板搜索', document.querySelectorAll('.palette__item').length === 1);
    await capture('palette');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(220);

    router.go('jos-tester');
    await sleep(320);
    await store.addHistory({
      apiId: 'postWaybill',
      apiName: '获取运单号',
      method: 'POST',
      url: 'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills',
      status: 400,
      ok: false,
      ms: 126,
      size: 210,
      body: '{}',
      error: '验签失败'
    });
    findButton('历史')?.click();
    await sleep(280);
    record('请求历史抽屉', document.querySelectorAll('.history-item').length >= 1);
    await capture('jos-history');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(200);
    router.go('home');
    await sleep(280);
    record('首页最近请求', document.querySelectorAll('.activity-item').length >= 1);
    await capture('home-recent');

    record('运行时错误为零', errors.length === 0, errors.join(' | ').slice(0, 300));
    record('应用信息', Boolean(appInfo?.electron), `Electron ${appInfo?.electron || '?'}`);
  } catch (error) {
    record('冒烟测试异常', false, error?.stack || String(error));
  }

  // Smoke runs use real UI state and persistence, so restore the user's settings/history before exit.
  store.replaceSettings(initialSettings);
  await store.flush();
  store.history = initialHistory;
  await window.toolbox.state.saveHistory(initialHistory);

  const passed = results.filter((item) => item.ok).length;
  const failed = results.filter((item) => !item.ok).length;
  await window.toolbox.smoke.done({
    passed,
    failed,
    total: results.length,
    version,
    results
  });
}
