import { sleep } from '../core/format.js';
import { getVisibleTools } from '../core/registry.js';
import { setTheme } from '../core/theme.js';

export async function runBrandHierarchySmoke({ router, record }) {
  const check = (name, ok, detail = '') => record(`品牌与目录层级 · ${name}`, ok, detail);
  const initialTool = router.currentId();
  const go = async id => { router.go(id); for (let i=0;i<100&&router.currentId()!==id;i++) await sleep(30); await sleep(100); };
  const wait = async condition => { for (let i=0;i<100;i++) { if (condition()) return; await sleep(30); } throw new Error('品牌图片加载超时'); };
  const loaded = image => Boolean(image?.complete && image.naturalWidth > 0);
  const platforms = getVisibleTools().filter(tool => tool.group === '接口测试工具');
  try {
    await go('home');
    for (const tool of platforms) {
      const card = document.querySelector(`.tool-card[href="#/${tool.id}"]`);
      const home = card.querySelector('.tool-card__logo');
      const sidebar = document.querySelector(`.nav-item[data-tool="${tool.id}"] .nav-item__logo`);
      await wait(() => loaded(home) && loaded(sidebar));
      check(`${tool.title}首页与功能入口品牌同源且图片加载成功`, home.src === tool.logoUrl && sidebar.src === tool.logoUrl
        && home.getBoundingClientRect().width === 21 && sidebar.getBoundingClientRect().width === 18);
    }
    check('文本工具保留原SVG功能图标', Boolean(document.querySelector('.tool-card[href="#/json-tool"] .tool-card__icon svg'))
      && Boolean(document.querySelector('.nav-item[data-tool="json-tool"] svg')));
    await window.toolbox.smoke.capture('brands-home-all-platforms');
    document.querySelector('.sidebar-search').click(); await sleep(100);
    const input = document.querySelector('.palette__input');
    input.value = '平台'; input.dispatchEvent(new Event('input', { bubbles: true }));
    for (const tool of platforms) {
      const item = [...document.querySelectorAll('.palette__item')].find(item => item.querySelector('strong').textContent === tool.title);
      const image = item?.querySelector('.palette__item-logo');
      await wait(() => loaded(image));
      check(`${tool.title}快速跳转与侧栏品牌同源`, image.src === tool.logoUrl && image.getBoundingClientRect().width === 18);
    }
    await window.toolbox.smoke.capture('brands-palette-all-platforms');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(180);
    for (const theme of ['light','dark']) {
      setTheme(theme); await sleep(260);
      const colors = theme === 'light' ? ['rgb(30, 64, 175)','rgb(3, 105, 161)','rgb(17, 17, 17)']
        : ['rgb(147, 197, 253)','rgb(125, 211, 252)','rgb(241, 245, 249)'];
      const first = [...document.querySelectorAll('.nav-group-toggle')];
      const child = [...document.querySelectorAll('.nav-folder-toggle:not(.nav-group-toggle)')];
      const tools = [...document.querySelectorAll('.sidebar-nav .nav-item:not(.nav-item--top-level)')];
      check(`${theme}目录层级与功能文字使用对应主题配色`, first.every(node => getComputedStyle(node).color === colors[0])
        && child.every(node => getComputedStyle(node).color === colors[1]) && tools.every(node => getComputedStyle(node).color === colors[2]),
        JSON.stringify({ first: getComputedStyle(first[0]).color, child: getComputedStyle(child[0]).color, tool: getComputedStyle(tools[0]).color }));
      check(`${theme}首页为一级直达入口且不折叠`, getComputedStyle(document.querySelector('.nav-item[data-tool="home"]')).color === colors[0]
        && !document.querySelector('.nav-item[data-tool="home"] .nav-folder__chevron') && !document.querySelector('[data-directory-id="group-workspace"]'));
      await window.toolbox.smoke.capture(`brands-hierarchy-${theme}`);
    }
  } finally { setTheme('light'); await go(initialTool); }
}
