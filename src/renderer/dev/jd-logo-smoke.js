import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';
import { getTool } from '../core/registry.js';
import { JD_MALL_LOGO } from '../../platforms/common/renderer/brand-assets.js';

export async function runJdLogoSmoke({ router, record }) {
  const check = (name, ok) => record(`京东商城图标 · ${name}`, ok);
  const initialTool = router.currentId();
  const rail = document.querySelector('[data-testid="sidebar-toggle"]');
  const domestic = document.querySelector('[data-testid="domestic-platform-toggle"]');
  const railWasCollapsed = rail.getAttribute('aria-expanded') === 'false';
  const domesticWasCollapsed = domestic.getAttribute('aria-expanded') === 'false';
  const items = [
    { toolId: 'jos-tester', platformId: 'jd-sp-api', title: '京东 SP-API 平台' },
    { toolId: 'jd-logistics-cloud', platformId: 'jd-logistics-cloud', title: '京东物流云平台' }
  ];
  const wait = async (condition) => { for (let i = 0; i < 100; i++) { if (condition()) return; await sleep(30); } throw new Error('京东图标或页面加载超时'); };
  const go = async (id) => { router.go(id); await wait(() => router.currentId() === id); await sleep(100); };
  const loaded = (node) => node?.complete && node.naturalWidth >= 38;
  if (railWasCollapsed) rail.click();
  if (domesticWasCollapsed) domestic.click();
  try {
    await go('home');
    for (const item of items) {
      const tool = getTool(item.toolId);
      const card = document.querySelector(`.tool-card[href="#/${item.toolId}"]`);
      const image = card.querySelector('.tool-card__logo');
      await wait(() => loaded(image));
      check(`${item.title}首页入口使用同一本地商城图片`, tool.logoUrl === JD_MALL_LOGO.url && tool.entryLogoUrl === JD_MALL_LOGO.url
        && image.src === JD_MALL_LOGO.url && image.getBoundingClientRect().width === 21 && card.querySelector('h3').textContent === item.title);
    }
    check('抖音首页也使用与侧栏一致的品牌图标', document.querySelector('.tool-card[href="#/douyin"] .tool-card__logo')?.src
      === document.querySelector('.nav-item[data-tool="douyin"] .nav-item__logo')?.src);
    await window.toolbox.smoke.capture('glass-jd-mall-home');

    document.querySelector('.sidebar-search').click(); await sleep(80);
    const search = document.querySelector('.palette__input');
    search.value = '京东'; search.dispatchEvent(new Event('input', { bubbles: true })); await sleep(80);
    const results = [...document.querySelectorAll('.palette__item')];
    await wait(() => results.length === 2 && results.every((node) => loaded(node.querySelector('.palette__item-logo'))));
    check('快速跳转两个京东入口使用商城图标且保留标题', results.every((node) => node.querySelector('.palette__item-logo').src === JD_MALL_LOGO.url
      && node.querySelector('.palette__item-logo').getBoundingClientRect().width === 18)
      && JSON.stringify(results.map((node) => node.querySelector('strong').textContent)) === JSON.stringify(items.map(({ title }) => title)));
    await window.toolbox.smoke.capture('glass-jd-mall-palette');
    results[1].click(); await wait(() => router.currentId() === 'jd-logistics-cloud'); await sleep(220);
    check('更换图标后快捷入口仍进入原物流云页面', document.querySelector('.jos-page')?.dataset.platformId === 'jd-logistics-cloud');

    for (const theme of ['light', 'dark']) {
      setTheme(theme); await sleep(70);
      for (const item of items) {
        await go(item.toolId);
        const page = document.querySelector('.jos-page');
        const header = page.querySelector('.jos-head__logo');
        const sidebar = document.querySelector(`.nav-item[data-tool="${item.toolId}"] .nav-item__logo`);
        await wait(() => loaded(header) && loaded(sidebar));
        check(`${theme}/${item.title}侧栏和标题统一且保持尺寸`, header.src === JD_MALL_LOGO.url && sidebar.src === JD_MALL_LOGO.url
          && header.getBoundingClientRect().width === 38 && sidebar.getBoundingClientRect().width === 18);
        check(`${theme}/${item.title}名称和平台身份不变`, page.dataset.platformId === item.platformId && page.querySelector('h1').textContent === item.title);
        document.querySelector('.sidebar-nav').scrollTop = 0;
        await window.toolbox.smoke.capture(`glass-jd-mall-${item.toolId}-${theme}`);
      }
    }
  } finally {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    setTheme('light');
    await go(initialTool);
    if (domesticWasCollapsed && domestic.getAttribute('aria-expanded') === 'true') domestic.click();
    if (railWasCollapsed && rail.getAttribute('aria-expanded') === 'true') rail.click();
  }
}
