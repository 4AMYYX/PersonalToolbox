import { sleep } from '../core/format.js';
import { getVisibleTools } from '../core/registry.js';
import { APIS, DOMAINS } from '../tools/jos-tester/apis.js';
import { runWorkspaceSmoke } from './workspace-smoke.js';
import { runLiquidMaterialSmoke } from './liquid-material-smoke.js';
import { runLogisticsSmoke } from './logistics-smoke.js';
import { runExpandedPlatformsSmoke } from './expanded-platforms-smoke.js';
import { runCryptoSmoke } from './crypto-smoke.js';
import { runDiffSmoke } from './diff-smoke.js';
import { runSidebarSmoke } from './sidebar-smoke.js';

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
export async function runSmoke({ store, router, errors, version, appInfo, glass }) {
  const results = [];
  const initialSettings = structuredClone(store.settings);
  const initialHistory = structuredClone(store.history);
  const initialCredentials = store.credentials ? structuredClone(store.credentials) : null;
  const staleSmokeCredentialIds = store.credentialHistory
    .filter((record) => record?.appKey === 'smoke-app-key' && record?.token === 'smoke-token')
    .map((record) => record.id);
  for (const id of staleSmokeCredentialIds) await store.deleteCredentialHistory(id);
  const initialCredentialHistoryIds = new Set(store.credentialHistory.map((record) => String(record.id)));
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
    await runSidebarSmoke({ router, record });
    record('版本号已注入', /^\d+\.\d+\.\d+/.test(version), version);
    record('工具注册表可用', getVisibleTools().length >= 4, `${getVisibleTools().length} 个可见工具`);
    record('侧栏菜单渲染', document.querySelectorAll('.nav-item').length >= 4, `${document.querySelectorAll('.nav-item').length} 个菜单项`);

    await clickTool('home');
    record('首页路由', Boolean(document.querySelector('.home-page')));
    record('首页工具卡片', document.querySelectorAll('.tool-card').length >= 3, `${document.querySelectorAll('.tool-card').length} 张`);
    await capture('home');
    const restartButton = document.querySelector('[data-testid="restart-client"]');
    record('首页顶部显示重启客户端按钮', Boolean(restartButton?.closest('.topbar__actions')));
    restartButton?.click();
    await sleep(80);
    record('点击重启按钮先请求确认', document.querySelector('.modal-overlay .modal-card[aria-label="重启客户端"]')?.textContent.includes('未保存的临时报文'));
    document.querySelector('.modal-overlay .modal-card__actions .btn--ghost')?.click();
    await sleep(210);
    record('取消确认后客户端保持运行', !document.querySelector('.modal-overlay .modal-card[aria-label="重启客户端"]') && Boolean(document.querySelector('.home-page')));

    await clickTool('jos-tester');
    record('京东 SP-API 平台挂载', Boolean(document.querySelector('.jos-page')));
    record('京东 SP-API 主界面保留重启按钮', Boolean(document.querySelector('[data-testid="restart-client"]')));
    const josPage = document.querySelector('.jos-page');
    josPage?.__setDemoCredentials?.();
    const authActions = document.querySelector('.jos-auth-actions');
    const contentTypeCard = document.querySelector('[data-testid="jos-content-type-section"]');
    const contentTypeWidth = contentTypeCard?.getBoundingClientRect().width || 0;
    const parametersWidth = document.querySelector('.jos-parameters')?.getBoundingClientRect().width || 0;
    record('授权按钮位于请求参数与报文之间并左对齐', authActions?.previousElementSibling?.classList.contains('jos-parameters') && authActions?.nextElementSibling?.classList.contains('jos-split') && getComputedStyle(authActions).justifyContent === 'flex-start');
    record('Content-Type 卡片纵向排列并占一半宽度', getComputedStyle(contentTypeCard).flexDirection === 'column' && parametersWidth > 0 && Math.abs(contentTypeWidth / parametersWidth - 0.5) < 0.02 && contentTypeCard.querySelector('option[value=""]')?.textContent === '');
    const addressCard = document.querySelector('.jos-address-card');
    const scrollRegion = document.querySelector('[data-testid="jos-scroll-region"]');
    record('请求地址卡片统一包含接口行和实际地址行', addressCard?.contains(document.querySelector('[data-testid="jos-api"]')) && addressCard?.contains(document.querySelector('[data-testid="jos-request-url"]')) && addressCard.querySelector('.section-heading')?.textContent === '请求地址' && !document.querySelector('.jos-row__heading'));
    record('请求地址卡片固定在滚动区外', addressCard?.parentElement === josPage && scrollRegion?.parentElement === josPage && getComputedStyle(josPage).overflowY === 'hidden' && getComputedStyle(scrollRegion).overflowY === 'auto' && scrollRegion.scrollHeight > scrollRegion.clientHeight);
    record('地址栏不显示独立 cURL 按钮', !document.querySelector('[data-testid="jos-curl"]'));
    record('cURL 查看和复制入口位于请求详情', Boolean(document.querySelector('.request-details__section[data-section="curl"] .request-details__copy')));
    const paramHeader = document.querySelector('.jos-params-table thead th:nth-child(3)');
    const paramName = document.querySelector('.jos-params-table tbody .jos-param__system-key');
    const paramValue = document.querySelector('.jos-params-table tbody .jos-param__value');
    const readOnlySignMethod = getComputedStyle(document.querySelector('[data-row-id="system-signMethod"] .jos-param__readonly'));
    const readOnlyJosContentType = getComputedStyle(document.querySelector('[data-row-id="system-josContentType"] .jos-param__readonly'));
    const parameterValueFont = getComputedStyle(paramValue);
    const parameterNameFont = getComputedStyle(paramName);
    const queryKeyFont = getComputedStyle(document.querySelector('.jos-params-section--query .jos-param__key'));
    const queryValueFont = getComputedStyle(document.querySelector('.jos-params-section--query .jos-param__value'));
    const parameterFontMetrics = {
      headerWeight: getComputedStyle(paramHeader).fontWeight,
      name: { family: parameterNameFont.fontFamily, size: parameterNameFont.fontSize, weight: parameterNameFont.fontWeight },
      value: { family: parameterValueFont.fontFamily, size: parameterValueFont.fontSize, weight: parameterValueFont.fontWeight },
      readOnlySignMethod: { family: readOnlySignMethod.fontFamily, size: readOnlySignMethod.fontSize, weight: readOnlySignMethod.fontWeight },
      readOnlyJosContentType: { family: readOnlyJosContentType.fontFamily, size: readOnlyJosContentType.fontSize, weight: readOnlyJosContentType.fontWeight },
      queryKey: { family: queryKeyFont.fontFamily, size: queryKeyFont.fontSize, weight: queryKeyFont.fontWeight },
      queryValue: { family: queryValueFont.fontFamily, size: queryValueFont.fontSize, weight: queryValueFont.fontWeight }
    };
    record('参数表标题加粗，参数名和值统一使用 Arial 并加大加粗', getComputedStyle(paramHeader).fontWeight === '700'
      && parameterNameFont.fontFamily.toLowerCase().includes('arial')
      && parameterValueFont.fontFamily.toLowerCase().includes('arial')
      && parameterNameFont.fontSize === '11.5px'
      && parameterValueFont.fontSize === '12.5px'
      && parameterNameFont.fontWeight === '700'
      && parameterValueFont.fontWeight === '700'
      && readOnlySignMethod.fontFamily.toLowerCase().includes('arial')
      && readOnlySignMethod.fontSize === '12.5px'
      && readOnlySignMethod.fontWeight === '700'
      && readOnlyJosContentType.fontFamily.toLowerCase().includes('arial')
      && readOnlyJosContentType.fontSize === '12.5px'
      && readOnlyJosContentType.fontWeight === '700'
      && queryKeyFont.fontFamily.toLowerCase().includes('arial')
      && queryValueFont.fontFamily.toLowerCase().includes('arial')
      && queryKeyFont.fontWeight === '700'
      && queryValueFont.fontWeight === '700', JSON.stringify(parameterFontMetrics));
    record('字体样例入口和预览弹框已移除', !document.querySelector('[data-testid="jos-font-picker"]') && !document.querySelector('.parameter-font-dialog'));
    const configuredHeaderRows = Array.from(document.querySelectorAll('.jos-params-section--headers tbody tr'));
    const headerTableWrap = document.querySelector('.jos-params-section--headers .jos-params-table-wrap');
    const headerVisibleHeight = document.querySelector('.jos-params-section--headers thead').getBoundingClientRect().height
      + configuredHeaderRows.slice(0, 8).reduce((height, row) => height + row.getBoundingClientRect().height, 0);
    record('请求头默认完整显示8行', configuredHeaderRows.length === 8 && headerTableWrap.clientHeight >= headerVisibleHeight - 1, `${configuredHeaderRows.length} 行 / ${headerTableWrap.clientHeight}px 可视高度`);
    const headerFooter = document.querySelector('[data-testid="jos-headers-footer"]');
    const headerFooterRect = headerFooter?.getBoundingClientRect();
    const headerSectionRect = document.querySelector('[data-testid="jos-headers-section"]')?.getBoundingClientRect();
    record('请求头操作按钮位于卡片底部右侧', headerFooter?.previousElementSibling?.classList.contains('jos-params-table-wrap') && getComputedStyle(headerFooter).justifyContent === 'flex-end' && headerFooterRect?.right >= headerSectionRect?.right - 2);
    const queryFooter = document.querySelector('[data-testid="jos-query-footer"]');
    const queryFooterRect = queryFooter?.getBoundingClientRect();
    const querySectionRect = document.querySelector('[data-testid="jos-query-section"]')?.getBoundingClientRect();
    record('请求参数操作按钮位于卡片底部右侧', queryFooter?.previousElementSibling?.classList.contains('jos-params-table-wrap') && getComputedStyle(queryFooter).justifyContent === 'flex-end' && queryFooterRect?.right >= querySectionRect?.right - 2);
    const guidanceText = [
      '京东 SP-API 平台通用请求调试 · 平台签名由主进程处理，请求直连已登记网关',
      '系统请求头按配置生成；App-Secret 用于签名，默认忽略发送。',
      '这些参数会拼接到 URL；是否参与签名由当前平台规则决定。',
      '通用请求模式：手动填写 JSON/XML 请求报文',
      '选择接口后可载入示例，也可以直接填写通用请求报文。',
      '填好凭据与报文后点击发送，响应会显示在这里。'
    ];
    record('已移除指定的辅助提示文案', guidanceText.every((text) => !josPage.textContent.includes(text))
      && document.querySelector('[data-testid="jos-body"]')?.placeholder === '');
    const valueControls = Array.from(document.querySelectorAll('.jos-param__value-cell .jos-param__value'));
    const valueControlsAligned = valueControls.length > 0 && valueControls.every((control) => {
      const cell = control.closest('td');
      const cellStyle = getComputedStyle(cell);
      const controlStyle = getComputedStyle(control);
      const cellStart = cell.getBoundingClientRect().left + parseFloat(cellStyle.borderLeftWidth) + parseFloat(cellStyle.paddingLeft);
      const valueStart = control.getBoundingClientRect().left + parseFloat(controlStyle.borderLeftWidth) + parseFloat(controlStyle.paddingLeft);
      return controlStyle.textAlign === 'left' && Math.abs(valueStart - cellStart) <= 2;
    });
    record('请求头和参数输入框/下拉框从参数值列左边界对齐', valueControlsAligned);
    record('请求报文标题下载入口已替换为展开按钮', Boolean(document.querySelector('[data-testid="jos-request-expand"]')) && !document.querySelector('[data-testid="jos-request-download"]'));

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
    record('Accept 不显示为可编辑参数', !Array.from(document.querySelectorAll('.jos-params-section--headers .jos-param__key')).some((node) => (node.value || node.textContent).trim() === 'Accept'));
    record('Accept 仍用于实际请求且不进入签名字段', Boolean(josPage?.__getConfiguredHeaderRows?.().some((row) => row.key === 'Accept' && row.signable === false)));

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
    const blankQueryRow = document.querySelector('.jos-params-section--query tbody tr');
    record('空 Query 默认显示无提示文字的空白 Key-Value 行', document.querySelectorAll('.jos-params-section--query tbody tr').length === 1 && blankQueryRow?.classList.contains('is-placeholder') && blankQueryRow?.querySelector('.jos-param__key')?.value === '' && blankQueryRow?.querySelector('.jos-param__value')?.value === '' && blankQueryRow?.querySelector('.jos-param__key')?.getAttribute('placeholder') === '' && blankQueryRow?.querySelector('.jos-param__value')?.getAttribute('placeholder') === '' && blankQueryRow?.querySelector('.jos-param__ignore')?.disabled === true);
    const sampleButton = document.querySelector('.jos-request-tools button[title="示例"]');
    if (sampleButton) sampleButton.click();
    await sleep(160);
    const bodyValue = document.querySelector('[data-testid="jos-body"]')?.value || '';
    record('填充示例报文', bodyValue.includes('waybillDTO'), `${bodyValue.length} 字符`);
    const pageSearch = document.querySelector('[data-testid="jos-page-search"]');
    const pageSearchInput = document.querySelector('[data-testid="jos-page-search-input"]');
    const searchBodyControl = document.querySelector('[data-testid="jos-body"]');
    const searchAddressControl = document.querySelector('[data-testid="jos-request-url"]');
    let bodyFocusAttempts = 0;
    let addressFocusAttempts = 0;
    const originalBodyFocus = searchBodyControl?.focus?.bind(searchBodyControl);
    const originalAddressFocus = searchAddressControl?.focus?.bind(searchAddressControl);
    if (searchBodyControl) searchBodyControl.focus = (...args) => { bodyFocusAttempts += 1; return originalBodyFocus?.(...args); };
    if (searchAddressControl) searchAddressControl.focus = (...args) => { addressFocusAttempts += 1; return originalAddressFocus?.(...args); };
    record('主界面搜索默认隐藏', pageSearch?.hidden === true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
    await sleep(30);
    record('主界面 Ctrl+F 打开搜索栏', pageSearch?.hidden === false);
    if (pageSearchInput) {
      pageSearchInput.value = 'waybillDTO';
      pageSearchInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    record('主界面搜索可定位请求报文且不抢搜索焦点', document.querySelector('[data-testid="jos-page-search-count"]')?.textContent === '1 / 1' && document.querySelector('[data-testid="jos-body"]')?.classList.contains('jos-page-search__control-match') && bodyFocusAttempts === 0);
    if (pageSearchInput) {
      pageSearchInput.value = 'https';
      pageSearchInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    record('命中请求地址后仍可继续输入搜索词', pageSearchInput?.value === 'https' && Boolean(document.querySelector('[data-testid="jos-request-url"].jos-page-search__control-match')) && addressFocusAttempts === 0);
    pageSearchInput?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    record('Esc 关闭主界面搜索并清除选中标记', pageSearch?.hidden === true && !document.querySelector('.jos-page mark.request-details__match'));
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
    record('发送前签名提示为验签发送后生成', document.querySelector('[data-row-id="system-sign"] .jos-param__readonly')?.textContent === '验签发送后生成');
    record('系统请求头参数行', document.querySelectorAll('.jos-params-section--headers tbody tr.is-system').length >= 7);
    record('App-Secret 默认忽略发送', document.querySelector('.jos-params-section--headers [aria-label="忽略传参：X-JOS-App-Secret"]')?.checked === true);
    record('自动时间戳行可见', Boolean(document.querySelector('[data-testid="jos-header-timestamp"]')?.readOnly && document.querySelector('[data-testid="jos-timestamp-auto"]')?.checked));
    record('发送前详情为空', document.querySelector('.request-details__section[data-section="headers"] .request-details__empty')?.textContent.includes('发送请求后'));
    const emptyCurlSection = document.querySelector('.request-details__section[data-section="curl"]');
    emptyCurlSection?.querySelector('summary')?.click();
    await sleep(60);
    record('发送前详情中的 cURL 无命令', emptyCurlSection?.open === true && !emptyCurlSection.querySelector('.request-details__curl')?.textContent.trim());
    await capture('jos-details-empty');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(300);
    record('请求详情抽屉关闭', !document.querySelector('[data-testid="jos-request-details"]')?.classList.contains('is-open'));
    record('发送前详情不生成签名', document.querySelector('[data-row-id="system-sign"] .jos-param__readonly')?.textContent === '验签发送后生成');

    const addHeader = document.querySelector('[data-testid="jos-headers-add"]');
    addHeader?.click();
    const customHeaderRow = document.querySelector('.jos-params-section--headers tbody tr:last-child');
    const customHeaderKey = customHeaderRow?.querySelector('.jos-param__key');
    const customHeaderValue = customHeaderRow?.querySelector('.jos-param__value');
    record('新增请求头名称和值输入框不显示占位提示', customHeaderKey?.getAttribute('placeholder') === '' && customHeaderValue?.getAttribute('placeholder') === '');
    if (customHeaderKey) {
      customHeaderKey.value = 'X-Smoke-Header';
      customHeaderKey.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (customHeaderValue) {
      customHeaderValue.value = 'memory-only';
      customHeaderValue.dispatchEvent(new Event('input', { bubbles: true }));
    }
    record('自定义请求头新增与编辑', customHeaderKey?.value === 'X-Smoke-Header' && customHeaderValue?.value === 'memory-only');
    const headerWrapAfterNinthRow = document.querySelector('.jos-params-section--headers .jos-params-table-wrap');
    record('超过8行后请求头列表出现内部滚动', document.querySelectorAll('.jos-params-section--headers tbody tr').length === 9 && headerWrapAfterNinthRow.scrollHeight > headerWrapAfterNinthRow.clientHeight);
    document.querySelector('[data-testid="jos-headers-add"]')?.click();
    const deleteHeaderRow = document.querySelector('.jos-params-section--headers tbody tr:last-child');
    const deleteHeaderName = deleteHeaderRow?.querySelector('.jos-param__key');
    if (deleteHeaderName) {
      deleteHeaderName.value = 'X-Smoke-Delete';
      deleteHeaderName.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const deleteHeaderId = deleteHeaderRow?.dataset.rowId;
    const headerRowsBeforeMove = Array.from(document.querySelectorAll('.jos-params-section--headers tbody tr'));
    const headerIndexBeforeMove = headerRowsBeforeMove.findIndex((row) => row.dataset.rowId === deleteHeaderId);
    deleteHeaderRow?.querySelector('.jos-param__drag')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    const headerRowsAfterMove = Array.from(document.querySelectorAll('.jos-params-section--headers tbody tr'));
    const headerIndexAfterMove = headerRowsAfterMove.findIndex((row) => row.dataset.rowId === deleteHeaderId);
    record('自定义请求头可调整顺序且系统头固定', headerIndexAfterMove === headerIndexBeforeMove - 1 && headerRowsAfterMove.slice(0, 8).every((row) => row.classList.contains('is-system')));
    const deleteHeaderCheckbox = document.querySelector(`.jos-params-section--headers tbody tr[data-row-id="${CSS.escape(deleteHeaderId || '')}"] .jos-param__select`);
    if (deleteHeaderCheckbox) {
      deleteHeaderCheckbox.checked = true;
      deleteHeaderCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-testid="jos-headers-remove"]')?.click();
    record('请求头可删除选中行', !Array.from(document.querySelectorAll('.jos-params-section--headers tbody tr')).some((row) => row.querySelector('.jos-param__key')?.value === 'X-Smoke-Delete'));

    document.querySelector('[data-testid="jos-headers-reset"]')?.click();
    await sleep(100);
    const configuredAuthorizationFields = store.settings.jos?.parameterConfig?.platforms?.['jd-sp-api']?.authorizationFieldIds || ['appKey', 'token', 'secret'];
    const resetCustomHeader = Array.from(document.querySelectorAll('.jos-params-section--headers tbody tr')).find((row) => row.querySelector('.jos-param__key')?.value === 'X-Smoke-Header');
    const resetIdentity = document.querySelector('[data-row-id="system-identity"] .jos-param__value')?.value;
    const resetTimestamp = document.querySelector('[data-testid="jos-header-timestamp"]')?.value || '';
    record(
      '请求头重置只清空授权字段和自定义头值',
      configuredAuthorizationFields.every((fieldId) => document.querySelector(`[data-row-id="system-${CSS.escape(fieldId)}"] .jos-param__value`)?.value === '')
        && resetCustomHeader?.querySelector('.jos-param__key')?.value === 'X-Smoke-Header'
        && resetCustomHeader?.querySelector('.jos-param__value')?.value === ''
        && resetIdentity === 'vender'
        && /^\d{13}$/.test(resetTimestamp)
        && document.querySelector('[data-testid="jos-timestamp-auto"]')?.checked
    );
    josPage?.__setDemoCredentials?.();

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
    const encodedQueryUrl = document.querySelector('[data-testid="jos-request-url"]')?.value || '';
    record('Query 参数拼接并编码', encodedQueryUrl.includes('scopeSet=consignee+info'), encodedQueryUrl);

    const originalApiId = apiSelect.value;
    if (originalApiId !== 'listCarriers') {
      apiSelect.value = 'listCarriers';
      apiSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(110);
      record('请求头跨接口共享', Array.from(document.querySelectorAll('.jos-params-section--headers .jos-param__key')).some((node) => (node.value || node.textContent) === 'X-Smoke-Header'));
      record('切换接口按配置重建默认 Query', document.querySelectorAll('.jos-params-section--query tbody tr').length === 1 && document.querySelector('.jos-params-section--query .jos-param__key')?.value === 'scopeSet' && document.querySelector('.jos-params-section--query .jos-param__value')?.value === 'all');
      document.querySelector('[data-testid="jos-query-add"]')?.click();
      const extraQueryRow = document.querySelector('.jos-params-section--query tbody tr:last-child');
      const extraQueryKey = extraQueryRow?.querySelector('.jos-param__key');
      const extraQueryValue = extraQueryRow?.querySelector('.jos-param__value');
      if (extraQueryKey) {
        extraQueryKey.value = 'smokeExtra';
        extraQueryKey.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (extraQueryValue) {
        extraQueryValue.value = 'discard-me';
        extraQueryValue.dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelector('[data-testid="jos-query-reset"]')?.click();
      await sleep(100);
      const queryAfterReset = document.querySelector('.jos-params-section--query tbody tr');
      record(
        'Query 重置移除自定义行并恢复接口默认参数',
        document.querySelectorAll('.jos-params-section--query tbody tr').length === 1
          && queryAfterReset?.querySelector('.jos-param__key')?.value === 'scopeSet'
          && queryAfterReset?.querySelector('.jos-param__value')?.value === 'all'
      );
      apiSelect.value = originalApiId;
      apiSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(110);
      const blankAfterSwitch = document.querySelector('.jos-params-section--query tbody tr');
      record('切回无默认参数接口显示空白占位行', document.querySelectorAll('.jos-params-section--query tbody tr').length === 1 && blankAfterSwitch?.classList.contains('is-placeholder') && blankAfterSwitch?.querySelector('.jos-param__key')?.value === '');
      document.querySelector('[data-testid="jos-query-reset"]')?.click();
      const blankAfterReset = document.querySelector('.jos-params-section--query tbody tr');
      record('无默认 Query 的接口重置后保留空白占位行', document.querySelectorAll('.jos-params-section--query tbody tr').length === 1 && blankAfterReset?.classList.contains('is-placeholder') && blankAfterReset?.querySelector('.jos-param__key')?.value === '');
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
    const blankAfterDelete = document.querySelector('.jos-params-section--query tbody tr');
    record('删除全部 Query 后保留不发送占位行', document.querySelectorAll('.jos-params-section--query tbody tr').length === 1 && blankAfterDelete?.classList.contains('is-placeholder') && !document.querySelector('[data-testid="jos-request-url"]')?.value.includes('?'));

    const pageForDemo = document.querySelector('.jos-page');
    const sentDemo = pageForDemo?.__renderDemoRequest?.();
    record('发送快照包含验签结果与 Accept', sentDemo?.sign === 'SMOKE-SIGN' && sentDemo?.headers?.['X-JOS-Sign'] === sentDemo?.sign && sentDemo?.headers?.Accept === 'application/json' && !sentDemo?.sortedEntries?.some((entry) => entry.key === 'Accept'));
    document.querySelector('[data-testid="jos-open-credentials"]')?.click();
    await sleep(90);
    const curlSection = document.querySelector('.request-details__section[data-section="curl"]');
    curlSection?.querySelector('summary')?.click();
    await sleep(70);
    const curlCommand = curlSection?.querySelector('.request-details__curl')?.textContent || '';
    record('请求详情 cURL 复用最近一次发送快照且提供复制', curlCommand.includes(sentDemo?.url || '\u0000') && curlCommand.includes(`X-JOS-Sign: ${sentDemo?.sign || ''}`) && Boolean(curlSection?.querySelector('.request-details__copy')));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(170);
    document.querySelector('[data-testid="jos-open-credentials"]')?.click();
    await sleep(140);
    record('请求详情显示实际请求地址且位于请求头之前', document.querySelector('.request-details__section[data-section="url"]')?.nextElementSibling?.dataset.section === 'headers' && document.querySelector('[data-testid="jos-request-details-url"]')?.textContent === sentDemo?.url);
    record('请求详情展示发送头、参数和签名', document.querySelector('.request-details__sign-value')?.textContent === sentDemo?.sign && document.querySelector('.request-details__canonical')?.textContent.includes('App-Secret'));
    record('请求详情按要求显示明文 App-Secret', document.querySelector('.request-details__canonical')?.textContent.includes('smoke-secret') === true);
    await capture('jos-request-details');
    const canonicalBeforeSearch = document.querySelector('.request-details__canonical')?.textContent;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
    await sleep(50);
    const detailSearch = document.querySelector('[data-testid="request-details-search-input"]');
    record('请求详情打开时 Ctrl+F 显示搜索栏', !document.querySelector('[data-testid="request-details-search"]')?.hidden);
    if (detailSearch) {
      detailSearch.value = 'X-JOS-Sign';
      detailSearch.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await sleep(40);
    const firstSearchCount = document.querySelector('[data-testid="request-details-search-count"]')?.textContent || '';
    const firstSearchTotal = Number(firstSearchCount.split('/')[1]?.trim() || 0);
    record('搜索跨区域高亮并显示命中总数', firstSearchTotal >= 2 && document.querySelector('.request-details__match.is-current')?.textContent.toLowerCase().includes('x-jos-sign'));
    detailSearch?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const nextSearchCount = document.querySelector('[data-testid="request-details-search-count"]')?.textContent || '';
    record('Enter 定位下一个命中', nextSearchCount.startsWith('2 / ') && nextSearchCount.endsWith(`/ ${firstSearchTotal}`));
    detailSearch?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
    record('Shift+Enter 返回上一个命中且不改签名原文', document.querySelector('[data-testid="request-details-search-count"]')?.textContent === firstSearchCount && document.querySelector('.request-details__canonical')?.textContent === canonicalBeforeSearch);
    if (detailSearch) {
      detailSearch.value = 'curl --location';
      detailSearch.dispatchEvent(new Event('input', { bubbles: true }));
    }
    record('搜索可命中并自动展开原先折叠的 cURL 区域', document.querySelector('.request-details__section[data-section="curl"]')?.open === true && document.querySelector('.request-details__section[data-section="curl"] .request-details__match.is-current')?.textContent === 'curl --location');
    await capture('jos-request-details-search');
    detailSearch?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    record('Escape 先关闭搜索而保留详情抽屉', document.querySelector('[data-testid="request-details-search"]')?.hidden === true && document.querySelector('[data-testid="jos-request-details"]')?.classList.contains('is-open'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(180);

    document.querySelector('[data-testid="jos-save-auth"]')?.click();
    await sleep(260);
    const smokeCredential = store.credentialHistory.find((record) => record.appKey === 'smoke-app-key' && record.token === 'smoke-token');
    const historyCountAfterSave = store.credentialHistory.length;
    record('授权历史保存完整三项凭证', Boolean(smokeCredential?.secret === 'smoke-secret'));
    const secretField = document.querySelector('[data-row-id="system-secret"] .jos-param__value');
    if (secretField) {
      secretField.value = 'replacement-secret';
      secretField.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('[data-testid="jos-save-auth"]')?.click();
    await sleep(180);
    const changedSecretCount = store.credentialHistory.length;
    record('配置授权字段变化后保存为新组合', changedSecretCount === historyCountAfterSave + 1 && store.credentialHistory.some((record) => record.appKey === 'smoke-app-key' && record.token === 'smoke-token' && record.secret === 'replacement-secret'));
    document.querySelector('[data-testid="jos-save-auth"]')?.click();
    await sleep(180);
    record('配置授权字段完全相同时不重复保存', store.credentialHistory.length === changedSecretCount);
    document.querySelector('[data-testid="jos-show-auth-history"]')?.click();
    await sleep(180);
    record('历史授权树展示平台与请求头', document.querySelector('.auth-history__platform')?.textContent.includes('京东 SP-API 平台') && document.querySelector('.auth-history__section')?.textContent.includes('请求头'));
    document.querySelectorAll('.auth-history__record [data-testid="jos-auth-history-item"]')[1]?.click();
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
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
      await sleep(20);
      const mainSearchInput = document.querySelector('[data-testid="jos-page-search-input"]');
      if (mainSearchInput) {
        mainSearchInput.value = '验签失败';
        mainSearchInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      record('主界面搜索可定位响应 JSON 结构内容', Number.parseInt(document.querySelector('[data-testid="jos-page-search-count"]')?.textContent, 10) > 0 && Boolean(responseTreeHost?.querySelector('mark.request-details__match')));
      mainSearchInput?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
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
    record('工具标题为 JSON格式化', document.querySelector('.json-page h1')?.textContent === 'JSON格式化');
    record('JSON 工具主界面保留重启按钮', Boolean(document.querySelector('[data-testid="restart-client"]')));
    record('JSON 工具副标题正确且无冗余工具条和本地处理标记', document.querySelector('.json-page .page-head__main p')?.textContent.startsWith('输入对象或数组 JSON') && !document.querySelector('.json-toolbar') && !Array.from(document.querySelectorAll('.badge')).some((badge) => badge.textContent.trim() === '本地处理'));
    const jsonIconActions = Array.from(document.querySelectorAll('.json-panel-action, .json-output-expand'));
    record('输入输出操作统一为带悬停说明的图标', jsonIconActions.length === 6 && jsonIconActions.every((button) => !button.textContent.trim() && button.title === button.getAttribute('aria-label')));
    const editor = document.querySelector('.json-editor');
    if (editor) {
      editor.value = '{"name":"toolbox","count":2,"ok":true,"items":[null,false,{"empty":[]}]}'
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    record('JSON 格式化输出', document.querySelector('.json-output-tree')?.querySelector('.json-tree') && !document.querySelector('.json-output-tree')?.hidden);
    editor.value = '{"integer":3,"float":3.14,"string":"calm"}';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    const outputSurface = document.querySelector('.json-output-tree');
    const numberPrimitives = Array.from(document.querySelectorAll('.json-output-tree .json-tree__value--number .json-tree__primitive'));
    const stringPrimitive = document.querySelector('.json-output-tree .json-tree__value--string .json-tree__primitive');
    record('JSON 输出使用选定的冰川蓝浅色底色', getComputedStyle(outputSurface).backgroundColor === 'rgb(234, 242, 253)' && getComputedStyle(outputSurface).backgroundColor !== 'rgb(11, 18, 32)');
    record('整数和浮点数同色，字符串使用低调色', numberPrimitives.length === 2 && getComputedStyle(numberPrimitives[0]).color === getComputedStyle(numberPrimitives[1]).color && getComputedStyle(numberPrimitives[0]).color !== getComputedStyle(stringPrimitive).color);
    editor.value = '{"name":"toolbox","count":2,"ok":true,"items":[null,false,{"empty":[]}]}';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    const jsonTreeRoot = document.querySelector('.json-output-tree .json-tree__node[data-json-depth="0"]');
      record('JSON 工具格式化默认展开全部层级', jsonTreeRoot?.getAttribute('aria-expanded') === 'true' && document.querySelectorAll('.json-output-tree .json-tree__node[aria-expanded="false"]').length === 0);
    jsonTreeRoot?.querySelector('.json-tree__toggle')?.click();
    record('JSON 工具输出可折叠', jsonTreeRoot?.getAttribute('aria-expanded') === 'false' && jsonTreeRoot.querySelector('.json-tree__summary')?.textContent === 'Object · 4 项');
    record('JSON 自动输出无需格式化按钮', !document.querySelector('.json-toolbar') && document.querySelector('.json-output-tree')?.textContent.includes('toolbox'));

    const jsonPanelsTopBeforeError = document.querySelector('.json-split')?.getBoundingClientRect().top;
    editor.value = '1';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    const validationDescription = document.querySelector('.json-validation-card .modal-card__desc');
    record('标量 JSON 立即显示紧凑浮层且不遮挡报文', document.querySelector('.json-output-tree')?.hidden && document.querySelector('.json-validation-warning .modal-card--warning[role="alertdialog"]')?.textContent.includes('根节点必须是 JSON 对象或数组') && getComputedStyle(document.querySelector('.json-validation-warning')).position === 'absolute' && !document.querySelector('.modal-overlay') && !editor.hidden);
    record('错误提示不推动输入输出面板且说明长度受限', document.querySelector('.json-split')?.getBoundingClientRect().top === jsonPanelsTopBeforeError && getComputedStyle(validationDescription).webkitLineClamp === '2');
    document.querySelector('.json-validation-card .btn--primary')?.click();
    record('确认标量错误后光标定位到报文首位', document.activeElement === editor && editor.selectionStart === 0);
    editor.value = '12';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    record('连续输入仍无效时再次显示警告', Boolean(document.querySelector('.json-validation-warning .json-validation-card')) && document.querySelector('.json-validation-warning .json-validation-card')?.textContent.includes('根节点必须是 JSON 对象或数组'));
    document.querySelector('.json-validation-card .btn--primary')?.click();
    editor.value = '{"valid":true}';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    record('修正为有效对象后隐藏警告并立即格式化', document.querySelector('.json-validation-warning')?.hidden && !document.querySelector('.json-output-tree')?.hidden && document.querySelector('.json-output-tree')?.textContent.includes('valid'));
    editor.value = '{bad json';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    record('语法错误即时显示首个解析错误', Boolean(document.querySelector('.json-validation-warning .modal-card--warning[role="alertdialog"]')) && document.querySelector('.json-validation-warning')?.textContent.includes('第 1 行，第 2 列') && document.querySelector('.json-output-tree')?.hidden && !document.querySelector('.modal-overlay'));
    document.querySelector('.json-validation-card .btn--primary')?.click();
    record('确认语法错误后光标定位到第一个错误位置', document.activeElement === editor && editor.selectionStart === 1);
    editor.value = '{"name":"toolbox","count":2,"ok":true,"items":[null,false,{"empty":[]}]}';
    editor.dispatchEvent(new Event('input', { bubbles: true }));

    document.querySelector('.json-report-add')?.click();
    record('新增直接创建空报文并切换输入', document.querySelectorAll('.json-report-tab').length === 2 && editor?.value === '' && document.querySelector('.json-output-tree')?.hidden && !document.querySelector('.modal-overlay'));
    editor.value = '{"second":{"ok":true}}';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    record('第二个报文输入后自动格式化', !document.querySelector('.json-output-tree')?.hidden && document.querySelector('.json-output-tree')?.textContent.includes('second'));
    document.querySelector('.json-report-add')?.click();
    record('连续新增报文按当前数量编号', Array.from(document.querySelectorAll('.json-report-tab')).map((tab) => tab.textContent.trim()).join(',') === '报文 1,报文 2,报文 3' && editor?.value === '');
    document.querySelector('.json-report-remove[aria-label="删除报文 2"]')?.click();
    record('删除中间报文后后续编号连续重排', Array.from(document.querySelectorAll('.json-report-tab')).map((tab) => tab.textContent.trim()).join(',') === '报文 1,报文 2');
    document.querySelector('.json-report-remove[aria-label="删除报文 2"]')?.click();
    record('删除最后新增报文后只保留默认报文', document.querySelectorAll('.json-report-tab').length === 1 && editor?.value.includes('toolbox'));
    document.querySelector('.json-report-add')?.click();
    record('删除后新增复用连续编号', document.querySelectorAll('.json-report-tab')[1]?.textContent.trim() === '报文 2');
    editor.value = '{"second":{"ok":true}}';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.json-report-tab')?.click();
    record('报文切换保留各自内容', editor?.value.includes('toolbox') && document.querySelectorAll('.json-report-tab').length === 2);
    document.querySelectorAll('.json-report-tab')[1]?.click();
    record('切回第二个报文恢复输入和输出', editor?.value.includes('second') && document.querySelector('.json-output-tree')?.textContent.includes('second'));
    document.querySelector('.json-report-remove[aria-label="删除报文 2"]')?.click();
    record('新增报文可删除且默认报文保留', document.querySelectorAll('.json-report-tab').length === 1 && editor?.value.includes('toolbox'));
    document.querySelector('.json-report-add')?.click();
    const retainedDraft = JSON.stringify({ draft: '保留内容', sequence: 2, entries: Array.from({ length: 80 }, (_, index) => ({ index, value: `行 ${index}` })) }, null, 2);
    editor.value = retainedDraft;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    editor.setSelectionRange(42, 42);
    editor.scrollTop = 180;
    document.querySelector('.json-output-tree').scrollTop = 180;
    await clickTool('settings');
    await clickTool('json-tool');
    const resumedEditor = document.querySelector('.json-editor');
    const resumedTabs = document.querySelectorAll('.json-report-tab').length;
    record('切换到其他工具再回来保留全部报文与当前输入', resumedTabs === 2 && resumedEditor?.value === retainedDraft, `报文数 ${resumedTabs}，当前内容 ${resumedEditor?.value?.slice(0, 50) || '(空)'}`);
    record('切换回来后输入输出滚动位置和光标不变', resumedEditor?.scrollTop === 180 && resumedEditor?.selectionStart === 42 && document.querySelector('.json-output-tree')?.scrollTop === 180);
    document.querySelector('.json-report-tab')?.click();
    record('工具切换期间未丢失其他报文草稿', document.querySelector('.json-editor')?.value.includes('toolbox'));
    document.querySelectorAll('.json-report-tab')[1]?.click();
    document.querySelector('.json-output-expand')?.click();
    record('输出展开覆盖标题与报文标签', document.querySelector('.json-page')?.classList.contains('is-output-expanded') && getComputedStyle(document.querySelector('.json-panel--input')).display === 'none' && getComputedStyle(document.querySelector('.json-page .page-head')).display === 'none' && getComputedStyle(document.querySelector('.json-reports')).display === 'none');
    document.querySelector('.json-output-collapse')?.click();
    record('输出展开可返回并排视图', !document.querySelector('.json-page')?.classList.contains('is-output-expanded') && getComputedStyle(document.querySelector('.json-panel--input')).display !== 'none');
    const contextSample = {
      data: [
        {
          branchCode: '650005',
          address: {
            provinceId: 530000,
            districts: [{ name: '盘龙区', streets: [{ name: '联盟街道', codes: ['A', 'B'] }] }]
          }
        },
        { branchCode: '650006', address: { provinceId: 530100 } }
      ],
      metadata: { paging: { page: 1, pageSize: 20 } }
    };
    const activeJsonEditor = document.querySelector('.json-editor');
    activeJsonEditor.value = JSON.stringify(contextSample);
    activeJsonEditor.dispatchEvent(new Event('input', { bubbles: true }));
    let menuDebug = {};
    const openFieldMenu = (keyName, select = true) => {
      const keyNode = Array.from(document.querySelectorAll('.json-output-tree .json-tree__key')).find((node) => node.textContent.includes(keyName));
      if (!keyNode) { menuDebug = { keyFound: false, keyName }; return false; }
      if (select) {
        const range = document.createRange();
        range.selectNodeContents(keyNode);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
      } else window.getSelection()?.removeAllRanges();
      keyNode.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 360, clientY: 240 }));
      menuDebug = { keyFound: true, menuHidden: document.querySelector('.json-key-menu')?.hidden, itemCount: document.querySelectorAll('.json-key-menu [role="menuitem"]').length, path: keyNode.jsonPath };
      return !document.querySelector('.json-key-menu')?.hidden;
    };
    const clickFieldMenuItem = async (index) => {
      document.querySelectorAll('.json-key-menu [role="menuitem"]')[index]?.click();
      await sleep(60);
      return window.toolbox.clipboard.read();
    };
    const menuOpenedForSelectedField = openFieldMenu('provinceId');
    record('选中字段名后右键可打开复制菜单', menuOpenedForSelectedField && Array.from(document.querySelectorAll('.json-key-menu [role="menuitem"]')).map((item) => item.textContent).join(',') === '复制值,复制路径');
    const menuOpenedWithoutSelection = openFieldMenu('provinceId', false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    record('未选中字段名时悬停并右键也可打开菜单', menuOpenedWithoutSelection && document.querySelector('.json-key-menu')?.hidden);
    openFieldMenu('provinceId');
    const provincePathCopied = await clickFieldMenuItem(1);
    record('深层数组对象字段路径使用斜杠与数组序号', provincePathCopied === './data[0]/address/provinceId', `复制结果：${provincePathCopied}`);
    openFieldMenu('codes');
    record('嵌套数组字段路径按层级追加数组序号', await clickFieldMenuItem(1) === './data[0]/address/districts[0]/streets[0]/codes');
    openFieldMenu('address');
    record('对象字段复制为紧凑 JSON 且不带字段名', await clickFieldMenuItem(0) === '{"provinceId":530000,"districts":[{"name":"盘龙区","streets":[{"name":"联盟街道","codes":["A","B"]}]}]}');
    openFieldMenu('codes');
    record('数组字段复制为紧凑 JSON 方括号内容', await clickFieldMenuItem(0) === '["A","B"]');
    openFieldMenu('branchCode');
    record('字符串字段复制原始文本且不带 JSON 引号', await clickFieldMenuItem(0) === '650005');
    await capture('json-tool');

    await clickTool('xml-tool');
    const xmlEditor = document.querySelector('.xml-page .json-editor');
    record('XML 格式化工具挂载在文本工具下', Boolean(xmlEditor) && document.querySelector('.xml-page h1')?.textContent === 'XML格式化' && document.querySelector('.nav-item[data-tool="xml-tool"]'));
    record('XML 工具复用 JSON 双面板和图标操作布局', Boolean(document.querySelector('.xml-page .json-panel--input')) && Boolean(document.querySelector('.xml-page .json-panel--output')) && document.querySelectorAll('.xml-page .json-panel-action, .xml-page .json-output-expand').length === 6);
    const xmlPanelHeights = ['.xml-page .json-split', '.xml-page .json-panel--input', '.xml-page .json-panel--output'].map((selector) => document.querySelector(selector)?.getBoundingClientRect().height || 0);
    record('XML 输入输出面板撑满工作区高度', xmlPanelHeights.every((height) => height > 400), xmlPanelHeights.join(', '));
    const xmlInputActions = Array.from(document.querySelectorAll('.xml-page .json-panel--input .json-panel-action'));
    xmlInputActions[0]?.click();
    record('XML 示例按钮填入可格式化示例', xmlEditor?.value.includes('<?xml version="1.0"') && document.querySelector('.xml-output')?.textContent.includes('<order id="A-1001">'));
    xmlInputActions[1]?.click();
    record('XML 清空按钮清除输入、结果和校验提示', xmlEditor?.value === '' && document.querySelector('.xml-output')?.hidden && document.querySelector('.xml-page .json-validation-card') === null);
    if (xmlEditor) {
      xmlEditor.value = '<root><item id="1">first</item><item id="2">second</item></root>';
      xmlEditor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    record('XML 输入后即时缩进格式化', document.querySelector('.xml-output')?.textContent.includes('\n  <item id="1">first</item>') && !document.querySelector('.xml-output')?.hidden);
    xmlEditor.value = '<p>Hello <b>world</b>!</p>';
    xmlEditor.dispatchEvent(new Event('input', { bubbles: true }));
    record('XML 混合文本格式化时保留文本内容', document.querySelector('.xml-output')?.textContent === '<p>Hello <b>world</b>!</p>');
    xmlEditor.value = '<root><item></root>';
    xmlEditor.dispatchEvent(new Event('input', { bubbles: true }));
    record('XML 非法输入立即显示错误且保留原报文', Boolean(document.querySelector('.xml-page .json-validation-card')) && document.querySelector('.xml-output')?.hidden && xmlEditor.value === '<root><item></root>' && !document.querySelector('.modal-overlay'));
    xmlEditor.value = '<root><item></root> ';
    xmlEditor.dispatchEvent(new Event('input', { bubbles: true }));
    record('XML 每次非法修改都会重新校验并更新提示', Boolean(document.querySelector('.xml-page .json-validation-card')) && document.querySelector('.xml-output')?.hidden);
    const xmlInvalidError = document.querySelector('.xml-page .json-validation-card .modal-card__desc')?.textContent || '';
    record('XML 错误提示截断长度受限', xmlInvalidError.length > 0 && xmlInvalidError.length <= 220, `提示长度 ${xmlInvalidError.length}`);
    document.querySelector('.xml-page .json-validation-card .btn--primary')?.click();
    record('确认 XML 错误后输入框重新获得焦点', document.activeElement === xmlEditor);
    document.querySelector('.xml-page .json-report-add')?.click();
    xmlEditor.value = '<second><value>2</value></second>';
    xmlEditor.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.xml-page .json-report-tab')?.click();
    record('XML 多报文切换保留独立输入', xmlEditor.value === '<root><item></root> ' && document.querySelectorAll('.xml-page .json-report-tab').length === 2);
    document.querySelectorAll('.xml-page .json-report-tab')[1]?.click();
    record('XML 第二个报文格式化结果恢复', xmlEditor.value === '<second><value>2</value></second>' && document.querySelector('.xml-output')?.textContent.includes('<second>'));
    document.querySelector('.xml-page .json-report-add')?.click();
    xmlEditor.value = '<third />';
    xmlEditor.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.xml-page .json-report-remove[aria-label="删除报文 2"]')?.click();
    record('XML 删除中间报文后按当前顺序重编号', Array.from(document.querySelectorAll('.xml-page .json-report-tab')).map((tab) => tab.textContent.trim()).join(',') === '报文 1,报文 2' && document.querySelector('.xml-page .json-report-remove[aria-label="删除报文 2"]'));
    let copiedXml = '';
    document.querySelector('.xml-page [aria-label="复制输出"]')?.click();
    await sleep(80);
    copiedXml = await window.toolbox.clipboard.read();
    record('XML 复制按钮复制当前格式化结果', copiedXml === document.querySelector('.xml-output')?.textContent);
    const xmlSaveButton = document.querySelector('.xml-page [aria-label="保存输出"]');
    record('XML 保存按钮提供 XML 文件名和保存提示', xmlSaveButton?.title === '保存输出' && xmlSaveButton?.getAttribute('aria-label') === '保存输出');
    xmlInputActions[1]?.click();
    xmlSaveButton?.click();
    await sleep(80);
    record('XML 空结果点击保存会提示且不会打开保存对话框', Boolean(document.querySelector('.toast')) && !document.querySelector('.modal-overlay'));
    document.querySelector('.xml-page .json-output-expand')?.click();
    record('XML 输出可展开并覆盖工具标题', document.querySelector('.xml-page')?.classList.contains('is-output-expanded') && getComputedStyle(document.querySelector('.xml-page .page-head')).display === 'none');
    document.querySelector('.xml-page .json-output-collapse')?.click();
    record('XML 输出可返回并排视图', !document.querySelector('.xml-page')?.classList.contains('is-output-expanded'));
    xmlEditor.value = '<catalog><book id="B-01"><title>Example XML</title><price>19.95</price></book></catalog>';
    xmlEditor.dispatchEvent(new Event('input', { bubbles: true }));
    record('XML 截图前路由与标题一致', router.currentId() === 'xml-tool' && document.querySelector('.xml-page h1')?.textContent === 'XML格式化', `route=${router.currentId()} title=${document.querySelector('.page-head h1')?.textContent}`);
    await sleep(700);
    await capture('xml-tool');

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
    record('命令面板打开', document.querySelector('.palette-overlay')?.hidden === false);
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
    document.querySelector('.jos-head__actions button')?.click();
    await sleep(280);
    record('请求历史抽屉', document.querySelectorAll('.history-item').length >= 1);
    await capture('jos-history');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(200);
    router.go('home');
    await sleep(280);
    record('首页最近请求', document.querySelectorAll('.activity-item').length >= 1);
    await capture('home-recent');

    await runWorkspaceSmoke({ router, store, record });
    await runLiquidMaterialSmoke({ router, store, record, glass });
    await runLogisticsSmoke({ router, store, record });
    await runExpandedPlatformsSmoke({ router, store, record });
    await runCryptoSmoke({ router, record });
    await runDiffSmoke({ router, record });
    record('运行时错误为零', errors.length === 0, errors.join(' | ').slice(0, 300));
    record('应用信息', Boolean(appInfo?.electron), `Electron ${appInfo?.electron || '?'}`);
  } catch (error) {
    record('冒烟测试异常', false, error?.stack || String(error));
  }

  // Smoke runs use UI state and persistence; restore user data and discard only this test's auth record.
  store.replaceSettings(initialSettings);
  await store.flush();
  store.history = initialHistory;
  await window.toolbox.state.saveHistory(initialHistory);
  for (const record of [...store.credentialHistory]) {
    if (!initialCredentialHistoryIds.has(String(record.id)) || (record.appKey === 'smoke-app-key' && record.token === 'smoke-token')) {
      await store.deleteCredentialHistory(record.id);
    }
  }
  if (initialCredentials) await store.saveCredentials(initialCredentials);
  else await store.clearCredentials();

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
