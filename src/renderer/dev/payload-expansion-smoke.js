import { sleep } from '../core/format.js';

export async function runPayloadExpansionSmoke({ router, openJosPage, record }) {
  const element = (id) => document.querySelector(`[data-testid="${id}"]`);
  const visible = (node) => Boolean(node && getComputedStyle(node).display !== 'none' && node.getBoundingClientRect().height > 0);
  const bounds = (node) => {
    const rect = node.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  };
  const equalBounds = (node, expected) => Object.entries(bounds(node)).every(([key, value]) => Math.abs(value - expected[key]) <= 2);
  const bodyValue = (value) => {
    element('jos-body').value = value;
    element('jos-body').dispatchEvent(new Event('input', { bubbles: true }));
  };

  router.go('json-tool'); await sleep(180);
  // Compare settled layouts: focusing a button while the page is translated
  // by its entrance animation can scroll an overflow-hidden parent by 6px.
  document.querySelector('.json-page').getAnimations().forEach((animation) => animation.finish());
  const jsonExpand = document.querySelector('.json-output-expand');
  const expandIcon = jsonExpand.innerHTML;
  jsonExpand.click();
  const collapse = document.querySelector('.json-output-collapse');
  const collapseIcon = collapse.innerHTML;
  const fullPageBounds = bounds(document.querySelector('.json-panel--output'));
  collapse.click();

  await openJosPage();
  const page = document.querySelector('.jos-page');
  page.getAnimations().forEach((animation) => animation.finish());
  const request = document.querySelector('.jos-request-panel');
  const response = document.querySelector('.jos-response-panel');
  const scroll = element('jos-scroll-region');
  record('请求响应标题下载按钮均替换为JSON工具同款展开图标', element('jos-request-expand').innerHTML === expandIcon && element('jos-response-expand').innerHTML === expandIcon && !request.querySelector('[data-testid="jos-request-download"]') && !response.querySelector('[aria-label="保存响应"]'));
  const requestIconBounds = bounds(element('jos-request-expand').querySelector('svg'));
  const responseIconBounds = bounds(element('jos-response-expand').querySelector('svg'));
  record('请求与响应展开图标实际渲染尺寸均为15像素', requestIconBounds.width === 15 && requestIconBounds.height === 15 && responseIconBounds.width === 15 && responseIconBounds.height === 15);
  const responseHead = response.querySelector('.panel__head');
  responseHead.style.width = '420px';
  const narrowIcon = bounds(element('jos-response-expand').querySelector('svg'));
  record('响应标题变窄时展开按钮和图标不缩小', element('jos-response-expand').getBoundingClientRect().width === 30 && narrowIcon.width === requestIconBounds.width && narrowIcon.height === requestIconBounds.height);
  responseHead.style.removeProperty('width');

  element('jos-response-expand').click();
  record('空响应也能展开并覆盖JSON工具相同内容区域', page.dataset.expandedPanel === 'response' && visible(document.querySelector('.jos-response-empty')) && equalBounds(response, fullPageBounds), JSON.stringify({ actual: bounds(response), expected: fullPageBounds }));
  record('响应展开后隐藏页面标题地址参数及请求面板', !visible(document.querySelector('.jos-head')) && !visible(document.querySelector('.jos-address-card')) && !visible(document.querySelector('.jos-parameters')) && !visible(request));
  record('响应展开图标切换为还原图标并标记展开状态', element('jos-response-expand').innerHTML === collapseIcon && element('jos-response-expand').getAttribute('aria-expanded') === 'true' && element('jos-response-expand').title === '还原响应报文');
  record('响应还原图标与请求展开图标保持相同尺寸', element('jos-response-expand').querySelector('svg').getBoundingClientRect().width === requestIconBounds.width && element('jos-response-expand').querySelector('svg').getBoundingClientRect().height === requestIconBounds.height);
  element('jos-response-expand').click();
  record('响应还原后恢复并排布局和页面控件', !page.classList.contains('is-payload-expanded') && visible(request) && visible(response) && visible(document.querySelector('.jos-address-card')));

  element('jos-api').value = 'postWaybill';
  element('jos-api').dispatchEvent(new Event('change', { bubbles: true }));
  const originalBody = JSON.stringify({ rows: Array.from({ length: 80 }, (_, id) => ({ id, text: 'request input' })) }, null, 2);
  bodyValue(originalBody);
  const editor = element('jos-body');
  editor.setSelectionRange(5, 12);
  editor.scrollTop = 80;
  scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight;
  const originalScroll = scroll.scrollTop;
  element('jos-request-expand').click();
  record('请求报文展开覆盖全页且另一面板与地址区隐藏', page.dataset.expandedPanel === 'request' && equalBounds(request, fullPageBounds) && !visible(response) && !visible(document.querySelector('.jos-address-card')), JSON.stringify({ actual: bounds(request), expected: fullPageBounds }));
  record('请求展开保留同一个编辑器及原文和选择区间', element('jos-body') === editor && editor.value === originalBody && editor.selectionStart === 5 && editor.selectionEnd === 12);
  record('请求展开后标题保留编辑操作并提供还原图标', visible(request.querySelector('[aria-label="格式化报文"]')) && visible(request.querySelector('[aria-label="复制"]')) && element('jos-request-expand').innerHTML === collapseIcon);
  bodyValue('{"editedInExpanded":true}');
  record('展开状态可编辑请求且复制使用新内容', !editor.disabled && page.__getDemoCopyTexts().request === '{"editedInExpanded":true}');
  await sleep(250);
  await window.toolbox.smoke.capture('jd-request-fullpage');
  element('jos-request-expand').click();
  record('请求还原后保留编辑内容并恢复滚动位置', editor.value === '{"editedInExpanded":true}' && !page.classList.contains('is-payload-expanded') && Math.abs(scroll.scrollTop - originalScroll) <= 2 && visible(response));

  page.__renderDemoResponse({ status: 200, body: { rows: [{ id: 1 }, { id: 2 }], ok: true }, headers: { 'x-expansion': 'kept' } });
  const root = document.querySelector('.jos-response-tree .json-tree__node[data-json-depth="0"]');
  root.querySelector('.json-tree__toggle').click();
  const responseSource = page.__getDemoResponseSource();
  const responseCopy = page.__getDemoCopyTexts().response;
  element('jos-response-expand').click();
  record('响应展开不重建JSON树并保留节点折叠状态', document.querySelector('.jos-response-tree .json-tree__node[data-json-depth="0"]') === root && root.getAttribute('aria-expanded') === 'false');
  record('响应展开不改变原始响应或复制内容', page.__getDemoResponseSource() === responseSource && page.__getDemoCopyTexts().response === responseCopy);
  root.querySelector('.json-tree__toggle').click();
  await sleep(250);
  await window.toolbox.smoke.capture('jd-response-fullpage');
  [...response.querySelectorAll('.tabs__btn')].find((button) => button.textContent === '响应头').click();
  record('响应展开时可正常切换响应头', visible(document.querySelector('.jos-response--headers')) && document.querySelector('.jos-response--headers').textContent.includes('x-expansion: kept') && page.dataset.expandedPanel === 'response');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  record('Esc可还原响应且保留当前响应头标签', !page.classList.contains('is-payload-expanded') && visible(document.querySelector('.jos-response--headers')));

  page.__renderDemoResponse({ status: 200, body: '<root><value>unchanged</value></root>' });
  element('jos-response-expand').click();
  record('非JSON响应也可展开且保留文本内容', page.dataset.expandedPanel === 'response' && visible(document.querySelector('.jos-response')) && document.querySelector('.jos-response').textContent.includes('<root>'));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
  record('展开响应仍可打开页面搜索', element('jos-page-search').hidden === false);
  element('jos-page-search-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  record('搜索框Esc优先关闭搜索而不还原面板', element('jos-page-search').hidden && page.dataset.expandedPanel === 'response');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  record('关闭搜索后Esc正常还原面板', !page.classList.contains('is-payload-expanded'));

  element('jos-request-expand').click();
  document.querySelector('[data-testid="restart-client"]').click();
  await sleep(30);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  record('弹框打开时Esc只关闭弹框不还原请求面板', page.dataset.expandedPanel === 'request');
  await sleep(200);
  element('jos-request-expand').click();
  record('反复展开还原后两侧内容保持不变', editor.value === '{"editedInExpanded":true}' && page.__getDemoResponseSource() === '<root><value>unchanged</value></root>');

  element('jos-response-expand').click();
  router.go('json-tool'); await sleep(180);
  record('展开中切换工具不会影响JSON工具布局', !document.querySelector('.jos-page') && !document.querySelector('.json-page').classList.contains('is-output-expanded'));
  await openJosPage();
  record('重新打开京东页面回到正常布局', !document.querySelector('.jos-page').classList.contains('is-payload-expanded') && visible(document.querySelector('.jos-request-panel')) && visible(document.querySelector('.jos-response-panel')));
}
