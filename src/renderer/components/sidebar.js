import { h, qsa } from '../core/dom.js';
import { icon, logoMark } from '../core/icons.js';
import { buildSidebarNavigation, directoryToolIds } from '../core/navigation-tree.js';
import { toolIcon } from './tool-icon.js';

export function createSidebar({ container, groups, navigation = buildSidebarNavigation(groups), version, onSearch }) {
  const shell = container.closest('.app-shell');
  let collapsed = true;
  let activeId = '';
  const directories = [];
  const tools = new Map();
  const nav = h('nav', { class: 'sidebar-nav', id: 'sidebar-nav', 'aria-label': '工具菜单' });
  const versionNode = h('span', { class: 'sidebar-version__label', text: `v${version}` });
  const toggleButton = h('button', {
    class: 'icon-btn sidebar-toggle', type: 'button', 'data-testid': 'sidebar-toggle',
    'aria-controls': 'sidebar', onclick: () => setCollapsed(!collapsed)
  }, icon('chevron-right', 16));

  function setCollapsed(value) {
    collapsed = value;
    shell?.classList.toggle('is-sidebar-collapsed', collapsed);
    container.dataset.collapsed = String(collapsed);
    toggleButton.setAttribute('aria-expanded', String(!collapsed));
    toggleButton.setAttribute('aria-label', collapsed ? '展开侧栏' : '收起侧栏');
    toggleButton.title = collapsed ? '展开侧栏' : '收起侧栏';
  }

  function syncDirectory(entry) {
    const { node, button, content, expanded, toolIds } = entry;
    const hasActive = toolIds.has(activeId);
    content.hidden = !expanded;
    button.setAttribute('aria-expanded', String(expanded));
    button.classList.toggle('is-active', hasActive && !expanded);
    const label = `${expanded ? '收起' : '展开'}${node.title}${node.shortcutLabel ? `（${node.shortcutLabel}）` : ''}${!node.children.length ? `（${node.emptyText || '暂无工具'}）` : ''}${hasActive ? `，当前：${tools.get(activeId)?.title || activeId}` : ''}`;
    button.setAttribute('aria-label', label);
    button.title = label;
    if (!expanded && content.contains(document.activeElement)) button.focus({ preventScroll: true });
  }

  const brand = h(
    'div',
    { class: 'sidebar-brand' },
    logoMark(36),
    h(
      'div',
      { class: 'sidebar-brand__text' },
      h('strong', { text: '接口测试工具箱' }),
      h('span', { text: 'Personal Toolbox' })
    ),
    toggleButton
  );

  const searchButton = h(
    'button',
    { class: 'sidebar-search', type: 'button', onclick: onSearch, title: '快速跳转到工具（Ctrl+K）', 'aria-label': '快速跳转到工具（Ctrl+K）' },
    icon('search', 16),
    h('span', { text: '快速跳转' }),
    h('kbd', { text: 'Ctrl K' })
  );

  function renderTool(tool, depth) {
    tools.set(tool.id, tool);
    return h('a', {
      class: `nav-item${depth === 0 ? ' nav-item--top-level' : ''}`, href: `#/${tool.id}`, dataset: { tool: tool.id },
      title: tool.title, 'aria-label': tool.title
    }, toolIcon(tool, { size: 18, imageClass: 'nav-item__logo' }),
      h('span', { class: 'nav-item__label', text: tool.title }));
  }

  function renderNode(node, depth = 0) {
    if (node.kind === 'tool') return renderTool(node.tool, depth);
    if (node.kind !== 'directory') throw new Error('未知导航节点类型');
    const content = h('div', { class: depth === 0 ? 'nav-group__children' : 'nav-folder__children',
      id: node.contentId || `${node.id}-links`, hidden: !node.expanded });
    const entry = { node, content, expanded: Boolean(node.expanded), toolIds: new Set(directoryToolIds(node)), button: null };
    const button = h('button', {
      class: `nav-folder-toggle${depth === 0 ? ' nav-group-toggle' : ''}`, type: 'button',
      'data-testid': `${node.id}-toggle`, 'data-directory-id': node.id, 'data-directory-depth': depth,
      'aria-controls': content.id,
      onclick: () => { entry.expanded = !entry.expanded; syncDirectory(entry); }
    }, icon(node.icon || 'folder', depth === 0 ? 15 : 18),
    h('span', { class: 'nav-folder__label', text: node.title }),
    depth === 0 && node.shortcutLabel ? h('kbd', { class: 'nav-directory__kbd', text: node.shortcutLabel, title: node.shortcutLabel }) : null,
    icon('chevron-down', 13, 'nav-folder__chevron'));
    entry.button = button;
    directories.push(entry);
    content.append(...node.children.map(child => renderNode(child, depth + 1)));
    if (!node.children.length) content.append(h('div', {
      class: 'nav-folder__empty', role: 'note', title: `暂未添加${node.title}`, 'aria-label': `暂未添加${node.title}`
    }, icon('more', 16), h('span', { class: 'nav-folder__empty-label', text: node.emptyText || '暂无工具' })));
    const fragment = document.createDocumentFragment();
    fragment.append(button, content);
    return fragment;
  }

  function renderNav() {
    directories.length = 0;
    tools.clear();
    nav.replaceChildren(...navigation.map(node => h('div', { class: 'nav-group' }, renderNode(node))));
    directories.forEach(syncDirectory);
  }

  const footer = h(
    'div',
    { class: 'sidebar-footer' },
    h(
      'a',
      { class: 'sidebar-version', href: '#/about', title: `查看版本信息（v${version}）`, 'aria-label': `查看版本信息（v${version}）` },
      icon('info', 17, 'sidebar-version__icon'),
      h('i', { class: 'sidebar-version__dot' }),
      versionNode
    ),
    h('a', { class: 'icon-btn', href: '#/settings', title: '设置', 'aria-label': '设置' }, icon('settings', 17))
  );

  container.replaceChildren(brand, searchButton, nav, footer);
  renderNav();
  setCollapsed(true);

  return {
    toggleDirectory(id) {
      const entry = directories.find(item => item.node.id === id);
      if (!entry) return;
      entry.expanded = !entry.expanded;
      syncDirectory(entry);
    },
    setActive(id) {
      activeId = id;
      for (const link of qsa('.nav-item', nav)) {
        link.classList.toggle('is-active', link.dataset.tool === id);
        if (link.dataset.tool === id) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      directories.forEach(syncDirectory);
    },
    destroy() {
      container.replaceChildren();
    }
  };
}
