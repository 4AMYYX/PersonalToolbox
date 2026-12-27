import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';
import { DEFAULT_ADDRESS_CONFIG } from '../../platforms/jd-sp-api/renderer/address-config.js';

export async function runWorkspaceSmoke({ router, store, record }) {
  const check = (name, ok, detail = '') => record(`多请求与玻璃界面 · ${name}`, ok, detail);
  const el = (id) => document.querySelector(`[data-testid="${id}"]`);
  const page = () => document.querySelector('.jos-page');
  const value = (node, text, event = 'input') => {
    node.value = text;
    node.dispatchEvent(new Event(event, { bubbles: true }));
  };
  const choose = (id) => value(el('jos-api'), id, 'change');
  const tab = (id) => document.querySelector(`[data-request-id="${id}"]`);
  const go = async (id) => { router.go(id); await sleep(180); };
  const wait = async (test) => {
    for (let i = 0; i < 200; i++) { if (await test()) return; await sleep(20); }
    throw new Error('等待请求或页签操作超时');
  };
  const theme = store.settings.theme;
  await go('jos-tester');
  await router.refresh();
  check('初始为请求1并提供新增操作', tab(1)?.getAttribute('aria-selected') === 'true' && Boolean(el('jos-request-add')));
  check('初始化只选中请求1而不主动聚焦', document.activeElement !== tab(1) && tab(1).getAttribute('tabindex') === '0');
  await window.toolbox.smoke.capture('glass-initial-request-tab');
  // Programmatic focus after a text input reproduces Chromium's focus-visible
  // behavior that used to draw a second border around the inner label button.
  el('jos-body').focus();
  tab(1).focus();
  check('页签聚焦不再出现内部嵌套边框', getComputedStyle(tab(1)).outlineStyle === 'none');
  const focusStyle = await window.toolbox.smoke.requestTabFocusStyle();
  check('键盘焦点提示绘制在整个页签组外侧', focusStyle.focused && focusStyle.innerOutline === 'none' && focusStyle.groupOutline === 'solid' && focusStyle.offset === '2px', JSON.stringify(focusStyle));
  tab(1).blur();
  const tabsBelowTitle = () => {
    const bar = el('jos-request-tabs');
    const title = page().querySelector('.jos-head');
    const address = page().querySelector('.jos-address-card');
    return title.nextElementSibling === bar && bar.parentElement === page()
      && bar.getBoundingClientRect().top >= title.getBoundingClientRect().bottom
      && bar.getBoundingClientRect().bottom <= address.getBoundingClientRect().top;
  };
  check('请求页签位于平台标题下方与请求地址上方', tabsBelowTitle());
  choose('postWaybill');
  value(el('jos-method'), 'POST', 'change');
  const first = page();
  first.__setDemoCredentials();
  value(el('jos-body'), '{"requestOne":{"nested":[1,2,3]}}');
  const firstEditor = el('jos-body');

  const firstKey = document.querySelector('[data-row-id="system-appKey"] .jos-param__value');
  value(firstKey, 'one-app-key');
  const qkey = document.querySelector('.jos-params-section--query .jos-param__key');
  value(qkey, 'workspace');
  value(document.querySelector('.jos-params-section--query .jos-param__value'), 'one');
  await sleep(120);
  const firstUrl = el('jos-request-url').value;
  first.__renderDemoResponse({ status: 201, body: { tab: 'one', nested: { list: [1, 2] } }, headers: { 'x-tab': 'one' } });
  const firstTree = document.querySelector('.jos-response-tree .json-tree__node');
  firstTree.querySelector('.json-tree__toggle').click();
  const firstScroll = el('jos-scroll-region');
  firstScroll.scrollTop = 200;
  firstEditor.focus(); firstEditor.setSelectionRange(2, 10);
  const scroll = firstScroll.scrollTop;
  el('jos-request-add').click();
  check('新增请求2，名称连续且默认空白', tab(2)?.getAttribute('aria-selected') === 'true' && el('jos-api').value === '' && el('jos-body').value === '');
  check('新页签不继承其他页签凭据', document.querySelector('[data-row-id="system-appKey"] .jos-param__value').value === '');
  check('新页签不继承响应或Query', el('jos-status').textContent === '未发送' && !el('jos-request-url').value.includes('workspace'));
  choose('patchWaybill');
  value(el('jos-body'), '{"requestTwo":true}');
  value(el('jos-suffix'), 'sp-order/v0/waybills/TAB-TWO');
  page().__setDemoCredentials();
  value(document.querySelector('[data-row-id="system-appKey"] .jos-param__value'), 'two-app-key');
  const second = page();
  second.__renderDemoResponse({ status: 202, body: { tab: 'two' }, headers: { 'x-tab': 'two' } });
  const secondUrl = el('jos-request-url').value;
  tab(1).click();
  check('切回请求1为原页面实例和原编辑器', page() === first && el('jos-body') === firstEditor);
  check('切换请求后页签仍在标题下方', tabsBelowTitle());
  check('请求1接口方法和地址未变化', el('jos-api').value === 'postWaybill' && el('jos-method').value === 'POST' && el('jos-request-url').value === firstUrl, JSON.stringify({api: el('jos-api').value, method: el('jos-method').value, url: el('jos-request-url').value, expected: firstUrl}));
  check('请求1请求体和凭据独立', firstEditor.value.includes('requestOne') && firstKey.value === 'one-app-key');
  check('请求1Query保留', el('jos-request-url').value.includes('workspace=one'));
  check('响应树原节点及折叠状态保留', document.querySelector('.jos-response-tree .json-tree__node') === firstTree && firstTree.getAttribute('aria-expanded') === 'false');
  check('请求1滚动和文本选择保留', firstScroll.scrollTop === scroll && firstEditor.selectionStart === 2 && firstEditor.selectionEnd === 10, JSON.stringify({scroll: firstScroll.scrollTop, expected: scroll, start: firstEditor.selectionStart, end: firstEditor.selectionEnd}));
  check('请求1状态码独立', el('jos-status').textContent === '201');
  tab(2).click();
  check('请求2接口地址及报文保留', page() === second && el('jos-api').value === 'patchWaybill' && el('jos-request-url').value === secondUrl && el('jos-body').value.includes('requestTwo'));
  check('请求2凭据及响应独立', document.querySelector('[data-row-id="system-appKey"] .jos-param__value').value === 'two-app-key' && el('jos-status').textContent === '202');
  el('jos-response-expand').click();
  await go('json-tool');
  const json = document.querySelector('.json-page');
  const jsonEditor = document.querySelector('.json-editor');
  value(jsonEditor, '{"cachedJson":{"items":[1,2]}}');
  await sleep(60);
  const jsonTree = document.querySelector('.json-output-tree .json-tree__node');
  jsonTree.querySelector('.json-tree__toggle').click();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true, bubbles: true }));
  check('隐藏请求页不响应其他工具的快捷键', !document.querySelector('[data-testid="jos-page-search"]'));
  await go('xml-tool');
  const xml = document.querySelector('.xml-page');
  const xmlEditor = document.querySelector('.xml-page .json-editor');
  value(xmlEditor, '<cached><item>two</item></cached>');
  await go('jos-tester');
  check('跨工具返回保留活动页签及响应展开状态', page() === second && tab(2).getAttribute('aria-selected') === 'true' && page().dataset.expandedPanel === 'response');
  el('jos-response-expand').click();
  check('跨工具返回和还原后页签位置正确且仅一份', tabsBelowTitle() && document.querySelectorAll('[data-testid="jos-request-tabs"]').length === 1);
  await go('json-tool');
  check('JSON跨工具保留同一编辑器和折叠节点', document.querySelector('.json-page') === json && document.querySelector('.json-editor') === jsonEditor && jsonEditor.value.includes('cachedJson') && document.querySelector('.json-output-tree .json-tree__node') === jsonTree && jsonTree.getAttribute('aria-expanded') === 'false');
  await go('xml-tool');
  check('XML跨工具保留原页面及报文', document.querySelector('.xml-page') === xml && document.querySelector('.xml-page .json-editor') === xmlEditor && xmlEditor.value === '<cached><item>two</item></cached>');
  await go('jos-tester');
  // Real signing IPC + controlled delayed response must update its owner offscreen.
  await window.toolbox.smoke.httpFixture({ status: 200, body: '{"owner":"two"}', headers: { 'x-owner': 'two' }, delay: 650 });
  const before = store.history[0]?.id;
  el('jos-send').click();
  await wait(() => el('jos-send').disabled);
  document.querySelector('[aria-label="关闭请求 2"]').click();
  check('发送中页签禁止关闭', Boolean(tab(2)) && !document.querySelector('.modal-card[aria-label="关闭请求 2？"]'));
  tab(1).click();
  check('请求2发送中仍可切到请求1', page() === first && !el('jos-send').disabled);
  await go('json-tool');
  await wait(() => store.history[0]?.id !== before && store.history[0]?.snapshotRef);
  await go('jos-tester');
  check('后台请求未污染活动页签响应', page() === first && el('jos-status').textContent === '201');
  tab(2).click();
  check('后台发送完成后响应回到所属页签', page() === second && second.__getDemoResponseSource() === '{"owner":"two"}' && !el('jos-send').disabled);
  const snapshot = await store.getHistorySnapshot(store.history[0]);
  check('后台历史快照归属正确且签名包含路径参数', snapshot.request.body.includes('requestTwo') && snapshot.request.pathParams.some((param) => param.key === 'waybillCode' && param.value === 'TAB-TWO') && snapshot.response.body.includes('two'));
  el('jos-open-credentials').click(); await sleep(220);
  check('当前详情对应请求2', el('jos-request-details').textContent.includes('TAB-TWO'));
  await go('home');
  check('离开京东页关闭详情遮罩', !document.querySelector('.drawer.is-open') && !document.querySelector('.drawer-mask.is-open'));
  await go('jos-tester');
  check('返回后仍可打开原发送快照', page() === second && !el('jos-request-details').classList.contains('is-open'));
  const previousHistoryIds = new Set(store.history.map((entry) => entry.id));
  await window.toolbox.smoke.httpFixture({ status: 200, body: '{"owner":"two-concurrent"}', delay: 400 });
  el('jos-send').click();
  await wait(() => el('jos-send').disabled);
  tab(1).click();
  await window.toolbox.smoke.httpFixture({ status: 200, body: '{"owner":"one-concurrent"}', delay: 180 });
  el('jos-send').click();
  await wait(() => el('jos-send').disabled);
  check('两个页签允许独立并发发送', first.querySelector('[data-testid="jos-send"]').disabled && second.querySelector('[data-testid="jos-send"]').disabled);
  await go('xml-tool');
  await wait(() => store.history.filter((entry) => !previousHistoryIds.has(entry.id) && entry.snapshotRef).length === 2);
  await go('jos-tester');
  check('并发响应一正确返回请求1', page() === first && first.__getDemoResponseSource().includes('one-concurrent'));
  tab(2).click();
  check('并发响应二正确返回请求2', page() === second && second.__getDemoResponseSource().includes('two-concurrent'));
  const concurrent = await Promise.all(store.history.filter((entry) => !previousHistoryIds.has(entry.id)).map((entry) => store.getHistorySnapshot(entry)));
  check('并发历史的请求体凭据与响应逐条对应', concurrent.some((item) => item.request.body.includes('requestOne') && item.request.headers['X-JOS-App-Key'] === 'one-app-key' && item.response.body.includes('one-concurrent')) && concurrent.some((item) => item.request.body.includes('requestTwo') && item.request.headers['X-JOS-App-Key'] === 'two-app-key' && item.response.body.includes('two-concurrent')));
  document.querySelector('[aria-label="关闭请求 2"]').click(); await sleep(30);
  check('关闭有内容页签要求确认', Boolean(document.querySelector('.modal-card[aria-label="关闭请求 2？"]')));
  document.querySelector('.modal-card[aria-label="关闭请求 2？"] .btn--ghost').click(); await sleep(200);
  check('取消关闭保留内容', page() === second && el('jos-body').value.includes('requestTwo'));
  document.querySelector('[aria-label="关闭请求 2"]').click(); await sleep(30);
  document.querySelector('.modal-card[aria-label="关闭请求 2？"] .btn--danger').click(); await sleep(200);
  check('确认关闭后回到邻近页签且内容未变', !tab(2) && page() === first && firstEditor.value.includes('requestOne'));
  el('jos-request-add').click();
  check('关闭后新页签序号不重复且内容为空', Boolean(tab(3)) && el('jos-body').value === '');
  document.querySelector('[aria-label="关闭请求 3"]').click(); await sleep(30);
  check('空白页签直接关闭', !tab(3) && page() === first);
  el('jos-request-add').click();
  const fourth = page();
  tab(4).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  check('键盘方向键切换页签', page() === first && document.activeElement === tab(1));
  tab(1).dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  check('键盘End切换到最后页签', page() === fourth);
  for (let i = 0; i < 12; i++) { tab(1).click(); tab(4).click(); }
  check('连续切换不重建页面也不重复挂载', page() === fourth && document.querySelectorAll('.jos-page').length === 1 && document.querySelectorAll('[data-testid="jos-request-details"]').length === 1);
  for (const mode of ['light', 'dark']) {
    setTheme(mode);
    for (const tool of ['home', 'jos-tester', 'json-tool', 'xml-tool', 'settings', 'about']) {
      await go(tool);
      if (tool !== 'jos-tester') await window.toolbox.smoke.capture(`glass-${tool}-${mode}`);
      check(`${mode} ${tool} 无横向溢出`, document.getElementById('view').scrollWidth <= document.getElementById('view').clientWidth + 1);
    }
    check(`${mode} 导航玻璃效果启用`, getComputedStyle(document.querySelector('.sidebar')).backdropFilter.includes('blur'));
    await go('jos-tester'); tab(1).click();
    await window.toolbox.smoke.capture(`glass-workspace-${mode}`);
    const authStyle = getComputedStyle(el('jos-save-auth'));
    check(`${mode} 保存授权按钮保持深色底与白色文字`, authStyle.backgroundImage.includes('gradient') && authStyle.color === 'rgb(255, 255, 255)');
    check(`${mode} 报文编辑背景稳定且文本可见`, getComputedStyle(el('jos-body')).backgroundColor !== 'rgba(0, 0, 0, 0)' && getComputedStyle(el('jos-body')).color !== getComputedStyle(el('jos-body')).backgroundColor);
  }
  const priorSettings = structuredClone(store.settings);
  const updated = structuredClone(store.settings.jos?.addressConfig || DEFAULT_ADDRESS_CONFIG);
  updated.platforms['jd-sp-api'].apis.workspaceTest = { ...updated.platforms['jd-sp-api'].apis.postWaybill, name: '缓存配置回归', apiName: 'workspaceTest', suffix: 'test/workspace' };
  store.setSettings({ jos: { addressConfig: updated } });
  await go('settings'); await go('jos-tester');
  check('设置中修改接口配置后缓存页可读取新选项', Boolean([...el('jos-api').options].find((option) => option.value === 'workspaceTest')));
  check('配置更新不会覆盖原请求报文或响应', page() === first && el('jos-body').value.includes('requestOne') && first.__getDemoResponseSource().includes('one'));
  tab(4).click();
  check('其他缓存页签也更新配置且保持空白编辑状态', Boolean([...el('jos-api').options].find((option) => option.value === 'workspaceTest')) && el('jos-body').value === '');
  store.replaceSettings(priorSettings);
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  await window.toolbox.smoke.viewport({ width: 1120, height: 700 }); await sleep(200);
  for (const mode of ['light', 'dark']) {
    setTheme(mode);
    for (const tool of ['jos-tester', 'json-tool', 'xml-tool', 'settings', 'home']) {
      await go(tool);
      check(`${mode} 最小窗口 ${tool} 布局无横向溢出`, document.getElementById('view').scrollWidth <= document.getElementById('view').clientWidth + 1);
    }
    await go('jos-tester');
    check(`${mode} 最小窗口发送按钮与页签可操作`, el('jos-send').getBoundingClientRect().right <= window.innerWidth && tab(4).getBoundingClientRect().width > 0);
    await window.toolbox.smoke.capture(`glass-minimum-${mode}`);
  }
  await window.toolbox.smoke.viewport(originalViewport); await sleep(100);
  setTheme(theme);
  await window.toolbox.smoke.httpFixture(null);
  await go('jos-tester');
  // Restart cleanup must release every cached page, timer and body portal.
  document.querySelector('[aria-label="关闭请求 4"]').click(); await sleep(20);
  document.querySelector('[aria-label="关闭请求 1"]').click(); await sleep(25);
  document.querySelector('.modal-card[aria-label="关闭请求 1？"] .btn--danger').click(); await sleep(200);
  check('关闭最后一个页签自动创建空白请求', document.querySelectorAll('[role="tab"][data-request-id]').length === 1 && el('jos-api').value === '' && el('jos-body').value === '');
  await router.prepareForRestart();
  check('重启清理释放所有页签及详情节点', !document.querySelector('.jos-page, .json-page, .xml-page, [data-testid="jos-request-details"]'));
  router.go('home', { replace: true }); await sleep(100);
}
