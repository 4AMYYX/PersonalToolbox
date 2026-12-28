import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';
import { getVisibleTools } from '../core/registry.js';
import { NAVIGATION_ITEMS } from '../../shared/navigation.js';

export async function runSidebarSmoke({ router, record }) {
  const check = (name, ok, detail = '') => record(`侧栏折叠 · ${name}`, ok, detail);
  const shell = document.querySelector('.app-shell');
  const toggle = document.querySelector('[data-testid="sidebar-toggle"]');
  const directory = document.querySelector('[data-testid="domestic-platform-toggle"]');
  const children = document.getElementById('domestic-platform-links');
  const nav = document.querySelector('.sidebar-nav');
  const initialTool = router.currentId();
  const initialSize = { width: innerWidth, height: innerHeight };
  const width = () => document.querySelector('.workspace').getBoundingClientRect().width;
  const go = async (id) => { router.go(id); for (let i = 0; i < 100; i++) { if (router.currentId() === id) break; await sleep(30); } await sleep(100); };
  const changeRail = async () => { toggle.click(); await sleep(100); };
  const changeDirectory = async () => { directory.click(); await sleep(70); };
  const capture = (name) => window.toolbox.smoke.capture(`glass-sidebar-${name}`);

  check('每次启动默认图标侧栏和折叠的平台目录', shell.classList.contains('is-sidebar-collapsed') && toggle.getAttribute('aria-expanded') === 'false'
    && children.hidden && directory.getAttribute('aria-expanded') === 'false');
  check('折叠宽度为72像素且文字序号隐藏', Math.abs(document.querySelector('.workspace').getBoundingClientRect().left - 72) < 1
    && getComputedStyle(document.querySelector('.nav-item__label')).display === 'none'
    && getComputedStyle(document.querySelector('.nav-item__kbd')).display === 'none');
  const platformTools = getVisibleTools().filter(({ group }) => group === '接口调试');
  check('十二个平台按原顺序归入国内快递平台', children.querySelectorAll('.nav-item').length === 12
    && JSON.stringify([...children.querySelectorAll('.nav-item')].map((node) => node.dataset.tool)) === JSON.stringify(platformTools.map(({ id }) => id)));
  check('目录不占工具序号快捷键且原生菜单映射不变', !directory.hasAttribute('data-tool') && !directory.querySelector('kbd')
    && JSON.stringify([...document.querySelectorAll('.nav-item')].map((node) => node.dataset.tool)) === JSON.stringify(NAVIGATION_ITEMS.map(({ id }) => id))
    && platformTools.every((tool) => {
      const item = document.querySelector(`.nav-item[data-tool="${tool.id}"]`);
      return item.querySelector('kbd').textContent === String(tool.shortcut) && item.querySelector('kbd').title === tool.shortcutLabel;
    }));
  check('隐藏子平台不占布局和Tab焦点', [...children.querySelectorAll('a')].every((node) => node.getClientRects().length === 0));
  await capture('startup');

  const foldedWidth = width();
  await changeRail();
  const wideWidth = width();
  const expectedGain = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')) - 72;
  check('展开侧栏准确调整内容区域且不自动展开目录', !shell.classList.contains('is-sidebar-collapsed')
    && Math.abs(foldedWidth - wideWidth - expectedGain) < 1 && children.hidden && toggle.getAttribute('aria-label') === '收起侧栏');
  await capture('wide-directory-closed');

  const previousTool = router.currentId();
  await changeDirectory();
  check('点击目录只显示子平台不跳转页面', !children.hidden && directory.getAttribute('aria-expanded') === 'true' && router.currentId() === previousTool);
  const vip = children.querySelector('[data-tool="vipshop"]');
  vip.click(); await sleep(180);
  check('点击展开后的平台正常进入原工具', router.currentId() === 'vipshop' && document.querySelector('.jos-page')?.dataset.platformId === 'vipshop'
    && vip.getAttribute('aria-current') === 'page');
  await capture('wide-directory-open');

  await go('jos-tester');
  const page = document.querySelector('.jos-page');
  const editor = page.querySelector('[data-testid="jos-body"]');
  const originalBody = editor.value;
  const originalSelection = [editor.selectionStart, editor.selectionEnd];
  editor.value = '{"sidebarCache":"保留请求内容"}';
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  editor.setSelectionRange(2, 8);
  await changeRail();
  check('侧栏收起后已展开目录保持图标列表', shell.classList.contains('is-sidebar-collapsed') && !children.hidden
    && children.querySelector('[data-tool="vipshop"]').getBoundingClientRect().width > 18);
  check('折叠释放空间并保留请求DOM内容和光标', Math.abs(width() - wideWidth - expectedGain) < 1
    && document.querySelector('.jos-page') === page && document.querySelector('[data-testid="jos-body"]') === editor
    && editor.value.includes('保留请求内容') && editor.selectionStart === 2 && editor.selectionEnd === 8);
  await changeDirectory();
  check('收起当前平台目录不改变页面并高亮目录', children.hidden && document.querySelector('.jos-page') === page
    && directory.classList.contains('is-active') && directory.title.includes('京东 SP-API'));
  await go('kuaishou');
  check('通过原路由进入隐藏平台不会自动展开任一开关', router.currentId() === 'kuaishou' && children.hidden
    && shell.classList.contains('is-sidebar-collapsed') && directory.title.includes('快手平台'));
  await go('json-tool'); await go('xml-tool'); await go('jos-tester');
  check('跨JSON和XML返回仍保留请求内容和目录状态', document.querySelector('.jos-page') === page && editor.value.includes('保留请求内容')
    && children.hidden && shell.classList.contains('is-sidebar-collapsed'));

  document.querySelector('.sidebar-search').click(); await sleep(100);
  check('图标模式搜索仍打开原命令面板', !document.querySelector('.palette-overlay').hidden);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(220);
  check('图标菜单具有名称提示及保留设置版本入口', [...document.querySelectorAll('.nav-item')].every((node) => node.title && node.getAttribute('aria-label'))
    && document.querySelector('.sidebar-footer a[href="#/settings"]').getBoundingClientRect().width > 0
    && getComputedStyle(document.querySelector('.sidebar-version .icon')).display !== 'none');

  await changeDirectory();
  for (const theme of ['light', 'dark']) {
    setTheme(theme); await sleep(80);
    check(`${theme}图标模式所有品牌图标显示且没有横向溢出`, [...children.querySelectorAll('.nav-item__logo')].every((node) => node.naturalWidth > 0 && node.getBoundingClientRect().width === 18)
      && nav.scrollWidth <= nav.clientWidth + 1 && document.body.scrollWidth <= innerWidth);
    await capture(`icons-${theme}`);
    await changeRail();
    check(`${theme}展开后文字和子平台恢复`, getComputedStyle(vip.querySelector('.nav-item__label')).display !== 'none' && !children.hidden);
    await capture(`wide-${theme}`);
    await changeRail();
  }
  await window.toolbox.smoke.viewport({ width: 1120, height: 700 }); await sleep(120);
  check('最小窗口图标列表可滚动且底部按钮留在窗口内', nav.scrollHeight > nav.clientHeight
    && document.querySelector('.sidebar-footer').getBoundingClientRect().bottom <= innerHeight
    && document.body.scrollWidth <= innerWidth);
  nav.scrollTop = nav.scrollHeight;
  check('滚动可到达最后一项设置', document.querySelector('.nav-item[data-tool="settings"]').getBoundingClientRect().bottom <= nav.getBoundingClientRect().bottom + 1);
  await capture('minimum');
  nav.scrollTop = 0;
  await window.toolbox.smoke.viewport(initialSize); await sleep(100);
  editor.value = originalBody; editor.dispatchEvent(new Event('input', { bubbles: true }));
  editor.setSelectionRange(...originalSelection);
  setTheme('light');
  await go(initialTool);
  if (shell.classList.contains('is-sidebar-collapsed')) await changeRail();
  if (children.hidden) await changeDirectory();
}
