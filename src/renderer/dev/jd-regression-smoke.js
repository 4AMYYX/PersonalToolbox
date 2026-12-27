import { sleep } from '../core/format.js';
import { clearParameterSession } from '../tools/jos-tester/session.js';
import { DEFAULT_ADDRESS_CONFIG } from '../../platforms/jd-sp-api/renderer/address-config.js';
import { runResponseStyleSmoke } from './response-style-smoke.js';
import { runPayloadExpansionSmoke } from './payload-expansion-smoke.js';

/** Additional tests use real Electron IPC, signer and safeStorage; HTTP replies are fixtures. */
export async function runJdRegressionSmoke({ store, router }) {
  const results = [];
  const initialSettings = structuredClone(store.settings);
  const initialHistory = structuredClone(store.history);
  const record = (name, ok, detail = '') => {
    results.push({ name: `JD回归 · ${name}`, ok: Boolean(ok), detail: String(detail) });
    console.log(`[jd-smoke] ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
  };
  const wait = async (predicate, label) => {
    for (let index = 0; index < 160; index += 1) {
      if (await predicate()) return;
      await sleep(25);
    }
    throw new Error(`等待超时：${label}`);
  };
  const element = (id) => document.querySelector(`[data-testid="${id}"]`);
  const input = (id, value) => {
    const node = element(id);
    node.value = value;
    node.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const choose = (id) => {
    const node = element('jos-api');
    node.value = id;
    node.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const openPage = async () => {
    router.go('home'); await sleep(100);
    router.go('jos-tester'); await sleep(160);
    await wait(() => element('jos-api'), '京东页面');
    await router.refresh();
  };
  const send = async () => {
    const previousId = store.history[0]?.id;
    element('jos-send').click();
    await wait(() => !element('jos-send').disabled && store.history[0]?.id !== previousId, '请求结束');
    await wait(() => store.history[0]?.snapshotRef, '加密快照保存');
    return store.history[0];
  };
  const openHistory = async (entry) => {
    document.querySelector('.jos-head__actions button').click();
    await sleep(40);
    document.querySelector(`.history-item[data-history-id="${entry.id}"]`).click();
    await wait(() => element('jos-history-details')?.getAttribute('aria-hidden') === 'false', '历史详情');
  };
  const closeHistory = async () => {
    element('jos-history-details').querySelector('[aria-label="关闭"]').click();
    await sleep(30);
  };

  try {
    await sleep(700); // Wait for initial window paint and startup transitions before UI captures.
    await runResponseStyleSmoke({ router, openJosPage: openPage, record, restoreTheme: initialSettings.theme });
    await runPayloadExpansionSmoke({ router, openJosPage: openPage, record });
    await window.toolbox.smoke.httpFixture({ status: 200, body: '{"originalResponse":true}', headers: { 'x-original-response': 'response-header' }, delay: 160 });
    const legacyAddressConfig = structuredClone(DEFAULT_ADDRESS_CONFIG);
    delete legacyAddressConfig.platforms['jd-sp-api'].apis.patchWaybill.resetBodyOnSelect;
    store.setSettings({ jos: { addressConfig: legacyAddressConfig, drafts: { patchWaybill: { overrides: { suffix: 'sp-order/v0/waybills/%7BwaybillCode%7D', body: '{"staleBody":true}' } } } } });
    await openPage();
    element('jos-open-credentials').click();
    await sleep(300);
    const detailsBounds = element('jos-request-details').getBoundingClientRect();
    record('请求详情占窗口右侧四分之三', Math.abs(detailsBounds.width - window.innerWidth * 0.75) <= 1 && getComputedStyle(element('jos-request-details')).right === '0px' && element('jos-request-details').classList.contains('is-open'), JSON.stringify({ width: detailsBounds.width, viewport: window.innerWidth, right: getComputedStyle(element('jos-request-details')).right }));
    element('jos-request-details').querySelector('[aria-label="关闭"]').click();
    const ids = [...element('jos-api').options].map((option) => option.value);
    record('更新运单位于打印数据与签约网点之间', ids.indexOf('patchWaybill') === ids.indexOf('batchPostWaybillPrintData') + 1 && ids.indexOf('listContractCarrierOutlets') === ids.indexOf('patchWaybill') + 1);
    choose('patchWaybill');
    record('默认PATCH与可见花括号模板', element('jos-method').value === 'PATCH' && element('jos-request-url').value.endsWith('/waybills/{waybillCode}'));
    record('旧本地配置和旧报文草稿在选择更新运单后清空', element('jos-body').value === '' && store.settings.jos.drafts.patchWaybill?.overrides?.body === '');
    record('首排后缀与第二排地址均显示可读占位符', element('jos-suffix').value === 'sp-order/v0/waybills/{waybillCode}' && element('jos-request-url').value.endsWith('/' + element('jos-suffix').value));
    input('jos-request-url', 'https://api-cn.jd.com/rest/sp-order/v0/waybills/%7BwaybillCode%7D');
    record('粘贴正式环境编码地址后首排后缀恢复花括号', element('jos-domain').value === 'prod' && element('jos-suffix').value === 'sp-order/v0/waybills/{waybillCode}');
    element('jos-domain').value = 'pre';
    element('jos-domain').dispatchEvent(new Event('change', { bubbles: true }));
    record('切换环境后两排占位符保持一致', element('jos-request-url').value === 'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/{waybillCode}' && element('jos-suffix').value.endsWith('/{waybillCode}'));
    choose('listCarriers');
    choose('patchWaybill');
    record('切换接口恢复草稿后后缀无URL编码', element('jos-suffix').value === 'sp-order/v0/waybills/{waybillCode}');
    input('jos-suffix', 'sp-order/v0/waybills/%7BwaybillCode%7D');
    record('首排直接输入编码占位符也统一显示', element('jos-suffix').value.endsWith('/{waybillCode}') && element('jos-request-url').value.endsWith('/{waybillCode}'));
    await sleep(150);
    await window.toolbox.smoke.capture('jd-address-placeholder');
    const initialCount = store.history.length;
    for (const address of [
      'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/{waybillCode}',
      'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/%7BwaybillCode%7D',
      'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/'
    ]) {
      input('jos-request-url', address);
      if (address.includes('waybillCode')) record(`地址同步后首排后缀可读 ${address.includes('%7B') ? '编码输入' : '原始输入'}`, element('jos-suffix').value.endsWith('/{waybillCode}'));
      element('jos-send').click();
      await wait(() => element('jos-path-dialog'), '路径参数填写框');
      record(`未填写路径参数打开填写框 ${address.endsWith('/') ? '空值' : address.includes('%7B') ? '编码占位符' : '原始占位符'}`, store.history.length === initialCount && element('jos-path-dialog').querySelector('label code')?.textContent === 'waybillCode' && element('jos-path-dialog').querySelector('input')?.value === '');
      const beforeApply = element('jos-request-url').value;
      element('jos-send').click();
      record('填写框打开期间重复发送不叠加弹框', document.querySelectorAll('[data-testid="jos-path-dialog"]').length === 1);
      element('jos-path-apply').click();
      record('空值应用显示行内错误且不发送不改地址', element('jos-path-error')?.hidden === false && store.history.length === initialCount && element('jos-request-url').value === beforeApply);
      if (address.endsWith('{waybillCode}')) {
        await sleep(350);
        await window.toolbox.smoke.capture('jd-path-parameter-input');
      }
      element('jos-path-cancel').click();
      record('取消填写不改变当前地址', !element('jos-path-dialog') && element('jos-request-url').value === beforeApply);
      await sleep(210);
    }
    document.querySelector('.jos-page').__setDemoCredentials();
    input('jos-request-url', 'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/{waybillCode}?scopeSet=original-query');
    element('jos-send').click();
    await wait(() => element('jos-path-dialog'), '填写实际运单号');
    const pathInput = element('jos-path-dialog').querySelector('input');
    pathInput.value = '{JD-SMOKE-001}'; pathInput.dispatchEvent(new Event('input', { bubbles: true }));
    element('jos-path-apply').click();
    record('输入框拒绝仍含花括号的值', element('jos-path-error')?.hidden === false && store.history.length === initialCount);
    pathInput.value = 'JD-SMOKE-001'; pathInput.dispatchEvent(new Event('input', { bubbles: true }));
    element('jos-path-apply').click();
    await wait(() => !element('jos-path-dialog') && element('jos-request-url').value.includes('/JD-SMOKE-001?'), '应用运单号并同步地址');
    record('应用参数自动补全两排地址并保留Query，等待用户核对发送', !element('jos-path-dialog') && element('jos-request-url').value.endsWith('/JD-SMOKE-001?scopeSet=original-query') && store.history.length === initialCount);
    record('填写真实运单号后两排地址同步', element('jos-suffix').value.endsWith('/JD-SMOKE-001') && element('jos-request-url').value.includes('/JD-SMOKE-001?'));
    input('jos-body', '{"originalRequest":true}');
    element('jos-send').click();
    await wait(() => element('jos-send').disabled, '开始发送');
    input('jos-request-url', 'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/JD-EDITED');
    input('jos-body', '{"editedRequest":true}');
    await wait(() => store.history[0]?.snapshotRef && !element('jos-send').disabled, '请求及快照完成');
    const first = store.history[0];
    const persisted = await window.toolbox.state.getHistorySnapshot(first.id);
    record('路径参数来自发送时地址且纳入签名', persisted.request.pathParams[0].value === 'JD-SMOKE-001' && persisted.request.sortedEntries.some((entry) => entry.source === 'path' && entry.key === 'waybillCode' && entry.value === 'JD-SMOKE-001'));
    record('发送期间编辑不污染历史请求', persisted.request.body === '{"originalRequest":true}' && persisted.request.url.includes('JD-SMOKE-001') && !persisted.request.url.includes('JD-EDITED'));
    record('发送后编辑请求不再显示上一条请求的响应提示', !document.querySelector('.jos-response__head').textContent.includes('上一条请求的响应'));
    record('完整保存Query、请求头、响应头与响应原文', persisted.request.queryParams[0]?.value === 'original-query' && persisted.request.headers['X-JOS-App-Key'] === 'smoke-app-key' && persisted.response.headers['x-original-response'] === 'response-header' && persisted.response.body === '{"originalResponse":true}');
    const editorBefore = [element('jos-api').value, element('jos-method').value, element('jos-request-url').value, element('jos-body').value];
    const loaded = await window.toolbox.state.load();
    store.history = loaded.history; // Force the history UI to decrypt from disk rather than its memory copy.
    await openHistory(first);
    const historyDetails = element('jos-history-details');
    record('历史请求详情同样占右侧四分之三', Math.abs(historyDetails.getBoundingClientRect().width - window.innerWidth * 0.75) <= 1 && getComputedStyle(historyDetails).right === '0px');
    let historyText = element('jos-history-details').textContent;
    record('点击历史主动打开只读详情并读取磁盘快照', historyText.includes('JD-SMOKE-001') && historyText.includes('originalRequest') && historyText.includes('originalResponse'));
    record('历史详情包含路径参数、签名来源与响应头', historyText.includes('路径参数') && historyText.includes('waybillCode · 路径参数') && historyText.includes('x-original-response'));
    record('查看历史不回填当前界面', JSON.stringify(editorBefore) === JSON.stringify([element('jos-api').value, element('jos-method').value, element('jos-request-url').value, element('jos-body').value]));
    await sleep(320); // Capture after the list closes and drawer slide-in completes.
    await window.toolbox.smoke.capture('jd-history-readonly');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
    const search = element('jos-history-details').querySelector('[data-testid="request-details-search-input"]');
    search.value = 'originalResponse'; search.dispatchEvent(new Event('input', { bubbles: true }));
    record('历史详情搜索保留可用', element('jos-history-details').querySelectorAll('mark.request-details__match').length > 0);
    await closeHistory();

    await window.toolbox.smoke.httpFixture({ status: 0, body: '', headers: {}, error: 'SMOKE connection refused' });
    const failed = await send();
    const failedSnapshot = await window.toolbox.state.getHistorySnapshot(failed.id);
    record('网络失败保留请求、状态0和错误信息', failedSnapshot.response.status === 0 && failedSnapshot.response.error.includes('connection refused') && failedSnapshot.request.pathParams[0].value === 'JD-EDITED');
    await window.toolbox.smoke.httpFixture({ status: 503, body: '{"errorList":[{"message":"business-error"}]}' });
    const business = await send();
    record('业务错误响应保留原文', (await window.toolbox.state.getHistorySnapshot(business.id)).response.body.includes('business-error'));

    const historyBeforeReselect = store.history.length;
    input('jos-request-url', 'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/222222');
    choose('');
    choose('patchWaybill');
    record('清空接口再选更新运单后两排恢复带括号模板', element('jos-suffix').value === 'sp-order/v0/waybills/{waybillCode}' && element('jos-request-url').value === 'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/{waybillCode}');
    record('重新选择更新运单清空请求体且不新增历史', element('jos-body').value === '' && store.history.length === historyBeforeReselect);
    await store.flush();
    const reloadedSettings = await window.toolbox.state.load();
    record('更新运单旧报文草稿已被空字符串覆盖保存', reloadedSettings.settings.jos.drafts.patchWaybill?.overrides?.body === '');
    record('重新选择后持久化草稿后缀恢复模板', store.settings.jos.drafts.patchWaybill?.overrides?.suffix === 'sp-order/v0/waybills/{waybillCode}');
    element('jos-send').click();
    await wait(() => element('jos-path-dialog'), '重新选择后的路径参数校验');
    record('恢复模板后发送重新要求填写空的waybillCode', element('jos-path-dialog').querySelector('input')?.value === '' && element('jos-path-dialog').querySelector('label code')?.textContent === 'waybillCode' && store.history.length === historyBeforeReselect);
    element('jos-path-cancel').click();
    await sleep(20);
    input('jos-request-url', 'https://api-cn-pre.jd.com/rest/sp-order/v0/waybills/333333');
    choose('listCarriers');
    choose('patchWaybill');
    record('经其他接口返回更新运单也清除已填路径值', element('jos-request-url').value.endsWith('/waybills/{waybillCode}') && !element('jos-request-url').value.includes('333333'));
    input('jos-body', '{}');
    choose('listCarriers');
    choose('patchWaybill');
    record('示例空对象也不会在切回更新运单后恢复', element('jos-body').value === '');
    input('jos-body', '{"manualBody":"discard"}');
    document.querySelector('[aria-label="恢复接口配置默认值"]').click();
    record('更新运单重置按钮同样清空报文与保存草稿', element('jos-body').value === '' && store.settings.jos.drafts.patchWaybill?.overrides?.body === '');
    await window.toolbox.smoke.capture('jd-waybill-empty-body');
    choose('postWaybill');
    input('jos-body', '{"preserveOtherApiBody":true}');
    choose('patchWaybill');
    choose('postWaybill');
    record('其他POST接口仍保留自己的请求报文草稿', element('jos-body').value === '{"preserveOtherApiBody":true}');
    choose('listCarriers');
    input('jos-suffix', 'sp-order/v0/carriers/custom-draft');
    choose('patchWaybill');
    choose('listCarriers');
    record('无动态参数的老接口仍正常恢复自定义地址草稿', element('jos-suffix').value === 'sp-order/v0/carriers/custom-draft');
    input('jos-suffix', 'sp-order/v0/carriers');

    await window.toolbox.smoke.httpFixture({ status: 200, body: '{"legacyCompatibility":true}' });
    const defaults = DEFAULT_ADDRESS_CONFIG.platforms['jd-sp-api'].apis;
    for (const apiId of ['postWaybill', 'batchPostWaybillPrintData', 'listContractCarrierOutlets', 'listCarriers', 'listPrintTemplates']) {
      choose(apiId);
      const api = defaults[apiId];
      if (api.requestBody) input('jos-body', api.sample);
      const entry = await send();
      const snap = await window.toolbox.state.getHistorySnapshot(entry.id);
      record(`老接口UI发送 ${apiId}`, snap.request.method === api.method && snap.request.url.includes(api.suffix) && snap.request.body === (api.requestBody ? api.sample.replace(/[\r\n]/g, '') : '') && !snap.request.sortedEntries.some((param) => param.source === 'path'));
    }

    const multiConfig = structuredClone(DEFAULT_ADDRESS_CONFIG);
    multiConfig.platforms['jd-sp-api'].apis.multiSmoke = { ...defaults.patchWaybill, resetBodyOnSelect: false, name: '多路径参数测试', suffix: 'test/{orderId}/items/{itemId}' };
    store.setSettings({ jos: { addressConfig: multiConfig } });
    await openPage(); choose('multiSmoke');
    document.querySelector('.jos-page').__setDemoCredentials();
    input('jos-request-url', 'https://api-cn-pre.jd.com/rest/test/ORDER-1/items/{itemId}');
    element('jos-send').click();
    await wait(() => element('jos-path-dialog'), '多个动态参数填写框');
    const multiInputs = [...element('jos-path-dialog').querySelectorAll('input')];
    record('多个路径参数逐行显示且回显已经填写的值', multiInputs.length === 2 && multiInputs[0].getAttribute('data-path-field') === 'orderId' && multiInputs[0].value === 'ORDER-1' && multiInputs[1].getAttribute('data-path-field') === 'itemId' && multiInputs[1].value === '');
    multiInputs[1].value = 'ITEM-2'; multiInputs[1].dispatchEvent(new Event('input', { bubbles: true }));
    element('jos-path-dialog').querySelector('form').requestSubmit();
    await wait(() => !element('jos-path-dialog') && element('jos-request-url').value.includes('/ORDER-1/items/ITEM-2'), '应用多个路径参数');
    input('jos-body', '{}');
    const multi = await send();
    const multiSnapshot = await window.toolbox.state.getHistorySnapshot(multi.id);
    record('新增任意配置接口复用多参数提取与签名', JSON.stringify(multiSnapshot.request.pathParams) === JSON.stringify([{ key: 'orderId', value: 'ORDER-1' }, { key: 'itemId', value: 'ITEM-2' }]) && multiSnapshot.request.sortedEntries.filter((param) => param.source === 'path').length === 2);

    choose('');
    input('jos-request-url', 'https://api-cn-pre.jd.com/rest/custom/{customCode}?q=keep');
    input('jos-body', '{}');
    element('jos-send').click();
    await wait(() => element('jos-path-dialog'), '通用地址路径参数填写');
    const customInput = element('jos-path-dialog').querySelector('input');
    record('通用地址从原始占位符提取任意字段名', customInput.getAttribute('data-path-field') === 'customCode');
    customInput.value = 'CUSTOM-1'; customInput.dispatchEvent(new Event('input', { bubbles: true }));
    element('jos-path-apply').click();
    await wait(() => !element('jos-path-dialog') && element('jos-request-url').value.includes('/custom/CUSTOM-1'), '应用通用路径参数');
    const beforeCustom = store.history[0]?.id;
    element('jos-send').click();
    await wait(() => document.querySelector('.modal-card[aria-label="尚未选择接口"]'), '通用请求确认');
    document.querySelector('.modal-card[aria-label="尚未选择接口"] .btn--primary').click();
    await wait(() => store.history[0]?.id !== beforeCustom && store.history[0]?.snapshotRef && !element('jos-send').disabled, '通用请求保存');
    const customSnapshot = await window.toolbox.state.getHistorySnapshot(store.history[0].id);
    record('通用地址应用后仍保留模板字段名并签署实际值', customSnapshot.request.pathParams[0]?.key === 'customCode' && customSnapshot.request.pathParams[0]?.value === 'CUSTOM-1' && customSnapshot.request.signString.includes('customCodeCUSTOM-1'));
    choose('multiSmoke');
    record('多个动态路径参数在重新选择后全部恢复模板', element('jos-suffix').value === 'test/{orderId}/items/{itemId}' && element('jos-request-url').value.endsWith('/test/{orderId}/items/{itemId}'));
    element('jos-send').click();
    await wait(() => element('jos-path-dialog'), '多参数接口重选后校验');
    record('多参数接口重选后输入框均为空', [...element('jos-path-dialog').querySelectorAll('input')].length === 2 && [...element('jos-path-dialog').querySelectorAll('input')].every((field) => field.value === ''));
    element('jos-path-cancel').click();
    await sleep(20);

    await store.addHistory({ id: 'legacy-jd-smoke', apiId: 'removed-api', apiName: '旧接口已删除', method: 'POST', url: 'https://api-cn-pre.jd.com/rest/old', body: '{"legacyBody":true}', status: 400 });
    await openHistory(store.history[0]);
    historyText = element('jos-history-details').textContent;
    record('旧记录及已删除接口仍可查看，缺失内容显示未记录', historyText.includes('legacyBody') && historyText.includes('未记录') && !historyText.includes('originalResponse'));
    await closeHistory();

    document.querySelector('.jos-head__actions button').click(); await sleep(30);
    document.querySelector('.history-card__head .btn--sm').click();
    await wait(() => document.querySelector('.modal-card[aria-label="清空请求历史？"]'), '清空确认');
    document.querySelector('.modal-card[aria-label="清空请求历史？"] .btn--danger').click();
    await wait(async () => (await window.toolbox.state.load()).history.length === 0, '历史清空');
    record('清空历史不修改当前请求地址和报文', element('jos-request-url').value.endsWith('/test/{orderId}/items/{itemId}') && element('jos-body').value === '{}');
  } catch (error) {
    record('回归测试异常', false, error?.stack || error);
  } finally {
    await window.toolbox.smoke.httpFixture(null);
    await router.refresh();
    router.go('home'); await sleep(110);
    await router.prepareForRestart();
    clearParameterSession();
    store.replaceSettings(initialSettings); await store.flush();
    router.go('home', { replace: true }); await sleep(80);
    await window.toolbox.state.saveHistory(initialHistory);
    store.history = initialHistory;
    await window.toolbox.smoke.record(results);
  }
}
