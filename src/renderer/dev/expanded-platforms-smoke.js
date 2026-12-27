import { EXPANDED_PLATFORM_CONFIGS } from '../../platforms/expanded-platforms.js';
import { getPlatformStore } from '../../platforms/common/renderer/store.js';
import { getLogisticsStore } from '../../platforms/jd-logistics-cloud/renderer/store.js';
import { getVisibleTools } from '../core/registry.js';
import { NAVIGATION_ITEMS } from '../../shared/navigation.js';
import { setTheme } from '../core/theme.js';
import { toast } from '../core/toast.js';
import { sleep } from '../core/format.js';

export async function runExpandedPlatformsSmoke({ router, store, record }) {
  const check = (name, ok, detail = '') => record(`平台扩展 · ${name}`, ok, detail);
  const el = (id) => document.querySelector(`[data-testid="${id}"]`);
  const page = () => document.querySelector('.jos-page');
  const value = (node, text, event = 'input') => { node.value = text; node.dispatchEvent(new Event(event, { bubbles: true })); };
  const wait = async (test, label = '界面') => { for (let i = 0; i < 120; i++) { if (test()) return; await sleep(50); } throw new Error(label + '超时'); };
  const go = async (id) => { router.go(id); await wait(() => router.currentId() === id); await sleep(120); };
  const esc = async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(200); };
  const input = (id) => page().querySelector(`[data-field-id="${id}"] .jos-param__value`);
  const platformPages = new Map();
  const oldSp = JSON.stringify(store.history);
  const logisticsStore = await getLogisticsStore();
  const oldJdl = JSON.stringify(logisticsStore.history);

  check('侧栏序号连续且原生菜单顺序一致', getVisibleTools().every((tool, index) => tool.shortcut === index + 1) && JSON.stringify(getVisibleTools().map(({ id }) => id)) === JSON.stringify(NAVIGATION_ITEMS.map(({ id }) => id)));
  check('没有新增华为、快手、唯品会或重复京东入口', !document.querySelector('.nav-item[data-tool="huawei"]') && document.querySelectorAll('.nav-item[data-tool="jd-logistics-cloud"]').length === 1);
  await window.toolbox.smoke.httpFixture({ status: 200, body: '{"success":true,"templates":[{"id":"smoke"}]}' });
  try {
    for (const config of EXPANDED_PLATFORM_CONFIGS) {
      await go(config.id);
      await wait(() => page()?.dataset.platformId === config.id, config.name);
      const scoped = await getPlatformStore(config.id);
      check(`${config.name}独立标题和请求页签`, page().querySelector('h1').textContent === config.name && Boolean(el('jos-request-tabs')));
      const apis = Object.entries(config.addressConfig.platforms[config.id].apis);
      check(`${config.name}接口数量`, el('jos-api').options.length === apis.length + 1);
      let index = 0;
      for (const [apiId, api] of apis) {
        value(el('jos-api'), apiId, 'change');
        for (const field of config.auth) value(input(field.fieldId), `smoke-${config.id}-${field.fieldId}`);
        if (api.requestBody) value(el('jos-body'), api.sample);
        check(`${config.name}/${apiId}地址带斜杠且方法可选`, el('jos-suffix').value === api.suffix && !el('jos-method').disabled && el('jos-method').value === 'POST');
        const count = scoped.history.length;
        el('jos-send').click(); await sleep(50);
        const confirm = [...document.querySelectorAll('.modal-card[aria-label="确认发送到正式环境？"]')].at(-1);
        check(`${config.name}/${apiId}保留正式环境确认`, Boolean(confirm));
        confirm?.querySelector('.btn--danger')?.click();
        await wait(() => scoped.history.length === count + 1 && !el('jos-send').disabled, config.name + apiId + '发送');
        const snapshot = scoped.history[0].snapshot.request;
        check(`${config.name}/${apiId}签名快照和实际响应`, snapshot.platformId === config.id && snapshot.method === 'POST' && el('jos-status').textContent === '200');
        if (config.id !== 'aikucun') check(`${config.name}/${apiId}密钥不外发`, !snapshot.url.includes(`smoke-${config.id}-secret`) && !snapshot.body.includes(`smoke-${config.id}-secret`));
        else check(`${config.name}/${apiId}nonce和协议appsecret一致`, Boolean(snapshot.computedValues.nonce) && new URL(snapshot.url).searchParams.get('appsecret') === 'smoke-aikucun-secret');
        if (['douyin','meituan'].includes(config.id)) check(`${config.name}/${apiId}实际表单参数展示完整`, snapshot.formParams.length > 0 && snapshot.body.includes(config.id === 'meituan' ? 'sig=' : 'param_json='));
        if (config.id === 'xiaohongshu') check(`${config.name}/${apiId}JSON公共字段正确合并`, JSON.parse(snapshot.body).appId === 'smoke-xiaohongshu-appKey');
        await scoped.flush();
        check(`${config.name}/${apiId}历史独立加密保存`, (await window.toolbox.platformState.action(config.id, 'load')).history.length === scoped.history.length);
        if (index++ === 0) {
          el('jos-save-auth').click(); await wait(() => scoped.credentialHistory.length === 1, '保存授权');
          check(`${config.name}按实际字段数量保存授权`, Object.keys(scoped.credentialHistory[0]).filter((key) => ['token','appKey','secret'].includes(key)).length === config.auth.length);
          const target = config.auth[0].fieldId;
          value(input(target), 'unsaved-current');
          page().querySelector('.jos-head__actions button').click(); await sleep(60);
          document.querySelector('.history-overlay:not([hidden]) .history-item').click(); await sleep(200);
          check(`${config.name}历史只读不覆盖当前凭据`, input(target).value === 'unsaved-current' && Boolean(document.querySelector('.request-details.is-open')));
          if (['douyin','meituan'].includes(config.id)) check(`${config.name}详情显示表单参数`, document.querySelector('.request-details.is-open').textContent.includes('表单参数'));
          await esc(); value(input(target), `smoke-${config.id}-${target}`);
        }
      }
      const activePage = page(); const editor = el('jos-body'); const text = editor.value;
      el('jos-request-add').click(); await sleep(50);
      check(`${config.name}新页签不复制凭据`, config.auth.every((field) => input(field.fieldId).value === ''));
      document.querySelectorAll('.request-tab-close')[1].click(); await sleep(60);
      check(`${config.name}空白页签关闭不误报丢弃内容`, document.querySelectorAll('[data-request-id]').length === 1 && !document.querySelector('.modal-card[aria-label="关闭请求 2？"]'));
      document.querySelector('[data-request-id="1"]').click(); await sleep(50);
      check(`${config.name}页签切换保留原页面`, page() === activePage && el('jos-body') === editor && editor.value === text);
      platformPages.set(config.id, { node: activePage, editor, text });
      el('jos-request-expand').click();
      check(`${config.name}请求报文可展开还原`, page().dataset.expandedPanel === 'request'); await esc();
      setTheme('light');
      el('jos-scroll-region').scrollTop = 0;
      await window.toolbox.smoke.capture(`glass-expanded-${config.id}`);
    }
    for (const [id, cached] of platformPages) {
      await go(id);
      check(`${id}跨平台切回保留DOM和报文`, page() === cached.node && el('jos-body') === cached.editor && el('jos-body').value === cached.text);
    }
    await go('json-tool'); await go('xml-tool'); await go('douyin');
    check('跨JSON/XML后新增平台状态保留', page() === platformPages.get('douyin').node);
    for (const theme of ['light','dark']) {
      setTheme(theme); await sleep(80);
      for (const tone of ['error','success','warning','info']) {
        document.getElementById('toast-root').replaceChildren();
        toast('请求报文最外层必须是非空 JSON 数组 []', { tone, duration: 8000 }); await sleep(240);
        await window.toolbox.smoke.capture(`glass-toast-${theme}-${tone}`); await sleep(80);
        const node = document.querySelector(`.toast--${tone}`); const style = getComputedStyle(node);
        const channels = style.backgroundColor.match(/[\d.]+/g).slice(0,3).map(Number);
        const luminance = channels.map((v) => { const c = v/255; return c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4; }).reduce((sum,c,i) => sum+c*[.2126,.7152,.0722][i],0);
        const contrast = 1.05/(luminance+.05);
        check(`${theme}/${tone}提示清晰且对比度合格`, style.color === 'rgb(255, 255, 255)' && contrast >= 4.5 && style.opacity === '1', contrast.toFixed(2));
      }
    }
    document.getElementById('toast-root').replaceChildren(); setTheme('light');
    check('原SP和物流云历史未被新增平台覆盖', JSON.stringify(store.history) === oldSp && JSON.stringify(logisticsStore.history) === oldJdl);
  } finally { await window.toolbox.smoke.httpFixture(null); }
}
