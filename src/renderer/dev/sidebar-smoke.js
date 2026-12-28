import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';
import { getVisibleTools } from '../core/registry.js';
import { NAVIGATION_ITEMS, NAVIGATION_DIRECTORIES } from '../../shared/navigation.js';
import { runJdLogoSmoke } from './jd-logo-smoke.js';
import { createSidebar } from '../components/sidebar.js';
import { h } from '../core/dom.js';
import { runBrandHierarchySmoke } from './brand-hierarchy-smoke.js';

export async function runSidebarSmoke({ router, record }) {
  const check = (name, ok, detail = '') => record(`侧栏折叠 · ${name}`, ok, detail);
  const shell = document.querySelector('.app-shell');
  const toggle = document.querySelector('[data-testid="sidebar-toggle"]');
  const directory = document.querySelector('[data-testid="domestic-platform-toggle"]');
  const children = document.getElementById('domestic-platform-links');
  const overseasDirectory = document.querySelector('[data-testid="overseas-platform-toggle"]');
  const overseasChildren = document.getElementById('overseas-platform-links');
  const directDirectory = document.querySelector('[data-testid="domestic-direct-toggle"]');
  const directChildren = document.getElementById('domestic-direct-links');
  const nav = document.querySelector('.sidebar-nav');
  const initialTool = router.currentId();
  const initialSize = { width: innerWidth, height: innerHeight };
  const width = () => document.querySelector('.workspace').getBoundingClientRect().width;
  const go = async (id) => { router.go(id); for (let i = 0; i < 100; i++) { if (router.currentId() === id) break; await sleep(30); } await sleep(100); };
  const changeRail = async () => { toggle.click(); await sleep(100); };
  const changeDirectory = async () => { directory.click(); await sleep(70); };
  const capture = (name) => window.toolbox.smoke.capture(`glass-sidebar-${name}`);

  const firstLevelGroups = [...nav.querySelectorAll('.nav-group-toggle')];
  check('每次启动一级和二级目录均折叠', shell.classList.contains('is-sidebar-collapsed') && toggle.getAttribute('aria-expanded') === 'false'
    && firstLevelGroups.length === NAVIGATION_DIRECTORIES.length
    && firstLevelGroups.every(button => button.getAttribute('aria-expanded') === 'false'
      && document.getElementById(button.getAttribute('aria-controls')).hidden)
    && children.hidden && directory.getAttribute('aria-expanded') === 'false');
  check('折叠宽度为72像素且文字序号隐藏', Math.abs(document.querySelector('.workspace').getBoundingClientRect().left - 72) < 1
    && getComputedStyle(document.querySelector('.nav-item__label')).display === 'none'
    && getComputedStyle(document.querySelector('.nav-directory__kbd')).display === 'none');
  const platformTools = getVisibleTools().filter(({ group }) => group === '接口测试工具');
  check('十二个平台按原顺序保留在国内平台物流', children.querySelectorAll('.nav-item').length === 12
    && JSON.stringify([...children.querySelectorAll('.nav-item')].map((node) => node.dataset.tool)) === JSON.stringify(platformTools.map(({ id }) => id)));
  check('二级目录和具体工具均无导航快捷键且工具顺序不变', !directory.hasAttribute('data-tool') && !directory.querySelector('kbd')
    && JSON.stringify([...document.querySelectorAll('.nav-item')].map((node) => node.dataset.tool)) === JSON.stringify(getVisibleTools().filter(tool => tool.sidebar !== false).map(({ id }) => id))
    && platformTools.every((tool) => {
      const item = document.querySelector(`.nav-item[data-tool="${tool.id}"]`);
      return !item.querySelector('kbd') && !tool.shortcut && !tool.shortcutLabel;
    }));
  check('隐藏子平台不占布局和Tab焦点', [...children.querySelectorAll('a')].every((node) => node.getClientRects().length === 0));
  check('海外目录与国内目录同级并列且默认收起', overseasDirectory?.parentElement === directory.parentElement
    && Boolean(directory.compareDocumentPosition(overseasDirectory) & Node.DOCUMENT_POSITION_FOLLOWING)
    && overseasDirectory.getAttribute('aria-expanded') === 'false' && overseasChildren.hidden);
  check('海外目录为空且不新增工具路由或快捷键', overseasChildren.querySelectorAll('.nav-item,a,button,input').length === 0
    && !overseasDirectory.hasAttribute('data-tool') && !overseasDirectory.hasAttribute('accesskey') && !overseasDirectory.querySelector('kbd')
    && getVisibleTools().length === NAVIGATION_ITEMS.length);
  check('三个二级目录依次为平台物流、快递直连、海外且默认折叠', directory.querySelector('.nav-folder__label').textContent === '国内平台物流'
    && directDirectory.querySelector('.nav-folder__label').textContent === '国内快递直连'
    && directDirectory.parentElement === directory.parentElement && directDirectory.parentElement === overseasDirectory.parentElement
    && directory.nextElementSibling.nextElementSibling === directDirectory && directDirectory.nextElementSibling.nextElementSibling === overseasDirectory
    && directChildren.hidden && directDirectory.getAttribute('aria-expanded') === 'false' && directDirectory.dataset.directoryDepth === '1');
  check('国内快递直连没有注册工具、接口或快捷键', directChildren.querySelectorAll('.nav-item,a,button,input').length === 0
    && !directDirectory.hasAttribute('data-tool') && !directDirectory.querySelector('kbd')
    && !getVisibleTools().some(tool => tool.id === 'domestic-direct'));
  await capture('startup');

  const foldedWidth = width();
  await changeRail();
  const wideWidth = width();
  const expectedGain = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')) - 72;
  check('展开侧栏准确调整内容区域且不自动展开目录', !shell.classList.contains('is-sidebar-collapsed')
    && Math.abs(foldedWidth - wideWidth - expectedGain) < 1 && children.hidden && toggle.getAttribute('aria-label') === '收起侧栏');
  await capture('wide-directory-closed');
  const beforeDirect = router.currentId();
  directDirectory.click(); await sleep(50);
  check('快递直连可独立展开空占位且不影响页面或其他目录', !directChildren.hidden && directChildren.textContent === '暂无快递公司'
    && children.hidden && overseasChildren.hidden && router.currentId() === beforeDirect);
  await capture('domestic-direct-empty');
  directDirectory.click();
  check('快递直连可重新折叠', directChildren.hidden && directDirectory.getAttribute('aria-expanded') === 'false');

  const groupToggles = [...nav.querySelectorAll('.nav-group-toggle')];
  check('首页独立直达且其余一级分类默认折叠为目录按钮', groupToggles.length === NAVIGATION_DIRECTORIES.length
    && !nav.querySelector('[data-directory-id="group-workspace"]')
    && nav.querySelector('[data-tool="home"]').classList.contains('nav-item--top-level')
    && !nav.querySelector('[data-tool="home"]').hasAttribute('aria-expanded') && !nav.querySelector('[data-tool="home"] kbd')
    && groupToggles.every(button => button.tagName === 'BUTTON' && button.getAttribute('aria-expanded') === 'false' && !button.hasAttribute('data-tool')
      && button.querySelector('kbd').textContent === NAVIGATION_DIRECTORIES.find(item => item.id === button.dataset.directoryId)?.shortcutLabel)
    && [...nav.querySelectorAll('.nav-item')].every(item => item.tagName === 'A' && !item.hasAttribute('aria-expanded') && !item.hasAttribute('aria-controls')));
  // Expand for the remaining interaction checks; the startup state was verified above.
  groupToggles.forEach(button => button.click());
  for (const button of groupToggles) {
    const content = document.getElementById(button.getAttribute('aria-controls'));
    const previousTool = router.currentId();
    button.click();
    check(`${button.dataset.directoryId}独立折叠不切换工具且隐藏全部后代`, content.hidden && button.getAttribute('aria-expanded') === 'false'
      && router.currentId() === previousTool && [...content.querySelectorAll('a,button')].every(node => node.getClientRects().length === 0));
    button.click();
    check(`${button.dataset.directoryId}可重新展开`, !content.hidden && button.getAttribute('aria-expanded') === 'true');
  }
  const textGroup = nav.querySelector('[data-directory-id="group-text-tools"]');
  const textChildren = document.getElementById(textGroup.getAttribute('aria-controls'));
  const toolBeforeGroupKeyboard = router.currentId();
  textGroup.focus();
  await window.toolbox.smoke.textInput({ type: 'key', key: 'Enter', character: true }); await sleep(60);
  check('目录按钮支持原生Enter键折叠且不跳转', textChildren.hidden && router.currentId() === toolBeforeGroupKeyboard,
    JSON.stringify({ hidden: textChildren.hidden, focused: document.activeElement === textGroup, route: router.currentId() }));
  if (textChildren.hidden) textGroup.click();
  const nativeItems = await window.toolbox.smoke.navigationMenu();
  check('原生目录快捷键从接口测试工具Ctrl1开始且首页无快捷键', NAVIGATION_DIRECTORIES[0].id === 'group-api'
    && !nativeItems.some(item => item.id === 'directory:group-workspace')
    && NAVIGATION_DIRECTORIES.every((item, index) =>
    nativeItems.find(native => native.id === `directory:${item.id}`)?.accelerator === `CmdOrCtrl+${index + 1}`)
    && nativeItems.filter(item => String(item.id).startsWith('tool:')).every(item => item.accelerator === null)
    && nativeItems.find(item => item.id === 'file:settings')?.accelerator === null);
  for (const item of NAVIGATION_DIRECTORIES) {
    const button = nav.querySelector(`[data-directory-id="${item.id}"]`);
    const before = button.getAttribute('aria-expanded');
    const route = router.currentId();
    await window.toolbox.smoke.navigationMenu(item.id); await sleep(60);
    check(`${item.label}原生目录命令只折叠目录不跳转`, button.getAttribute('aria-expanded') !== before && router.currentId() === route
      && !shell.classList.contains('is-sidebar-collapsed'));
    await window.toolbox.smoke.navigationMenu(item.id); await sleep(40);
  }

  const toolBeforeOverseas = router.currentId();
  await overseasDirectory.click(); await sleep(70);
  check('海外空目录展开只显示占位且不改变当前页面', !overseasChildren.hidden && overseasChildren.textContent === '暂无平台'
    && router.currentId() === toolBeforeOverseas && children.hidden && overseasDirectory.getAttribute('aria-expanded') === 'true');
  await capture('overseas-empty-light');
  setTheme('dark'); await sleep(80); await capture('overseas-empty-dark'); setTheme('light');
  await changeRail();
  check('海外目录在图标模式保留状态和暂无平台提示', !overseasChildren.hidden && children.hidden
    && overseasDirectory.title.includes('暂无平台') && getComputedStyle(overseasChildren.querySelector('.nav-folder__empty-label')).display === 'none');
  await changeRail();
  check('侧栏展开还原不重置海外空目录状态', !overseasChildren.hidden && overseasChildren.querySelector('.nav-folder__empty').getBoundingClientRect().height > 0);
  overseasDirectory.click(); await sleep(70);
  check('海外目录可重新收起且国内目录状态不变', overseasChildren.hidden && children.hidden && overseasDirectory.getAttribute('aria-expanded') === 'false');

  const previousTool = router.currentId();
  await changeDirectory();
  check('点击目录只显示子平台不跳转页面', !children.hidden && directory.getAttribute('aria-expanded') === 'true' && router.currentId() === previousTool);
  const vip = children.querySelector('[data-tool="vipshop"]');
  vip.click(); await sleep(180);
  check('点击展开后的平台正常进入原工具', router.currentId() === 'vipshop' && document.querySelector('.jos-page')?.dataset.platformId === 'vipshop'
    && vip.getAttribute('aria-current') === 'page');
  const activePlatformPage = document.querySelector('.jos-page');
  const apiGroup = nav.querySelector('[data-directory-id="group-api"]');
  const apiChildren = document.getElementById(apiGroup.getAttribute('aria-controls'));
  apiGroup.click();
  check('折叠上级保留下级目录状态并高亮当前平台所属目录', apiChildren.hidden && !children.hidden
    && directory.getAttribute('aria-expanded') === 'true' && apiGroup.classList.contains('is-active') && apiGroup.title.includes('唯品会')
    && document.querySelector('.jos-page') === activePlatformPage);
  apiGroup.click();
  check('展开上级还原原下级状态', !apiChildren.hidden && !children.hidden && vip.getClientRects().length > 0);
  overseasDirectory.click(); await sleep(70);
  check('海外目录开关与已展开国内目录和平台页面互不影响', !overseasChildren.hidden && !children.hidden
    && document.querySelector('.jos-page') === activePlatformPage && vip.getAttribute('aria-current') === 'page');
  overseasDirectory.click();
  await capture('wide-directory-open');

  await go('jos-tester');
  const page = document.querySelector('.jos-page');
  const editor = page.querySelector('[data-testid="jos-body"]');
  const originalBody = editor.value;
  const originalSelection = [editor.selectionStart, editor.selectionEnd];
  editor.value = '{"sidebarCache":"保留请求内容"}';
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  editor.setSelectionRange(2, 8);
  editor.focus();
  await window.toolbox.smoke.navigationMenu('group-api'); await sleep(50);
  check('在报文中使用一级目录命令保留内容光标和焦点', document.activeElement === editor && editor.selectionStart === 2 && editor.selectionEnd === 8
    && editor.value.includes('保留请求内容') && apiChildren.hidden);
  await window.toolbox.smoke.navigationMenu('group-api'); await sleep(50);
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
  check('设置仅保留底部齿轮且图标菜单具有名称提示', !nav.querySelector('[data-tool="settings"]')
    && [...document.querySelectorAll('.nav-item')].every((node) => node.title && node.getAttribute('aria-label'))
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
  check('滚动可到达最后一个工具', [...nav.querySelectorAll('.nav-item')].at(-1).getBoundingClientRect().bottom <= nav.getBoundingClientRect().bottom + 1);
  await capture('minimum');
  nav.scrollTop = 0;
  await window.toolbox.smoke.viewport(initialSize); await sleep(100);
  editor.value = originalBody; editor.dispatchEvent(new Event('input', { bubbles: true }));
  editor.setSelectionRange(...originalSelection);
  setTheme('light');
  document.querySelector('.sidebar-footer a[href="#/settings"]').click(); await sleep(250);
  check('底部齿轮仍可打开完整设置界面', router.currentId() === 'settings' && Boolean(document.querySelector('.settings-page')));
  await go(initialTool);
  if (shell.classList.contains('is-sidebar-collapsed')) await changeRail();
  if (children.hidden) await changeDirectory();
  await runJdLogoSmoke({ router, record });

  // A four-level directory fixture exercises the same renderer used by real groups.
  const fixtureSidebar = h('aside', { class: 'sidebar' });
  const fixture = h('div', { class: 'app-shell', style: { position: 'fixed', left: '-10000px', top: '0', width: '244px', height: '650px' } }, fixtureSidebar);
  document.body.append(fixture);
  const leaf = { kind: 'tool', tool: { id: 'fixture-leaf', title: '具体实现', icon: 'code' } };
  const tree = [{ kind: 'directory', id: 'fixture-root', title: '一级目录', expanded: true, children: [
    { kind: 'directory', id: 'fixture-region', title: '二级目录', expanded: false, children: [
      { kind: 'directory', id: 'fixture-country', title: '三级目录', expanded: false, children: [
        { kind: 'directory', id: 'fixture-service', title: '四级目录', expanded: false, children: [leaf] }
      ] },
      { kind: 'directory', id: 'fixture-empty', title: '空目录', expanded: false, children: [] }
    ] }
  ] }];
  const fixtureController = createSidebar({ container: fixtureSidebar, groups: [], navigation: tree, version: 'test', onSearch() {} });
  try {
    const buttons = [...fixtureSidebar.querySelectorAll('[data-directory-id]')];
    check('四级目录全部复用折叠按钮而具体实现不折叠', buttons.length === 5 && buttons.every(button => button.tagName === 'BUTTON')
      && !fixtureSidebar.querySelector('.nav-item').hasAttribute('aria-expanded'));
    for (const id of ['fixture-region','fixture-country','fixture-service']) fixtureSidebar.querySelector(`[data-directory-id="${id}"]`).click();
    const leafLink = fixtureSidebar.querySelector('.nav-item');
    check('逐层展开后可见原工具入口', leafLink.getClientRects().length > 0 && leafLink.getAttribute('href') === '#/fixture-leaf');
    fixtureController.setActive('fixture-leaf');
    const root = fixtureSidebar.querySelector('[data-directory-id="fixture-root"]');
    root.click();
    check('任意上级折叠保留下级展开状态并提示当前工具', !leafLink.getClientRects().length && root.classList.contains('is-active')
      && root.title.includes('具体实现') && buttons.filter(button => ['fixture-region','fixture-country','fixture-service'].includes(button.dataset.directoryId)).every(button => button.getAttribute('aria-expanded') === 'true'));
    root.click();
    check('任意深度父目录展开后恢复叶子及选中状态', leafLink.getClientRects().length > 0 && leafLink.getAttribute('aria-current') === 'page');
    const empty = fixtureSidebar.querySelector('[data-directory-id="fixture-empty"]'); empty.click();
    check('未来新增空目录同样可展开且无工具或快捷键', empty.getAttribute('aria-expanded') === 'true' && !empty.querySelector('kbd')
      && fixtureSidebar.querySelector('#fixture-empty-links .nav-folder__empty').textContent === '暂无工具');
  } finally { fixtureController.destroy(); fixture.remove(); }
  await runBrandHierarchySmoke({ router, record });
}
