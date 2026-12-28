import { h, qsa } from '../core/dom.js';
import { icon, logoMark } from '../core/icons.js';

export function createSidebar({ container, groups, version, onSearch }) {
  const shell = container.closest('.app-shell');
  let collapsed = true;
  let domesticExpanded = false;
  let activeId = '';
  let domesticButton = null;
  let domesticChildren = null;
  const domesticIds = new Set();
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

  function syncDomestic() {
    if (!domesticButton) return;
    domesticChildren.hidden = !domesticExpanded;
    domesticButton.setAttribute('aria-expanded', String(domesticExpanded));
    domesticButton.classList.toggle('is-active', domesticIds.has(activeId) && !domesticExpanded);
    const current = groups.flatMap((group) => group.items).find((tool) => tool.id === activeId);
    const label = `${domesticExpanded ? '收起' : '展开'}国内快递平台${domesticIds.has(activeId) ? `，当前：${current.title}` : ''}`;
    domesticButton.setAttribute('aria-label', label);
    domesticButton.title = label;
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

  function renderNav() {
    nav.replaceChildren();
    for (const group of groups) {
      const section = h('div', { class: 'nav-group' });
      section.appendChild(h('div', { class: 'nav-group__title', text: group.name }));
      let itemsContainer = section;
      if (group.name === '接口调试') {
        domesticChildren = h('div', { class: 'nav-folder__children', id: 'domestic-platform-links', hidden: true });
        domesticButton = h('button', {
          class: 'nav-folder-toggle', type: 'button', 'data-testid': 'domestic-platform-toggle',
          'aria-controls': 'domestic-platform-links',
          onclick: () => { domesticExpanded = !domesticExpanded; syncDomestic(); }
        }, icon('truck', 18), h('span', { class: 'nav-folder__label', text: '国内快递平台' }), icon('chevron-down', 13, 'nav-folder__chevron'));
        section.append(domesticButton, domesticChildren);
        itemsContainer = domesticChildren;
      }
      for (const tool of group.items) {
        if (itemsContainer === domesticChildren) domesticIds.add(tool.id);
        // Official platform logos first, then brand marks (JD / JDL), then the SVG icon.
        const brandMark = tool.brandMark || (tool.id === 'jos-tester' ? 'JD' : '');
        const link = h(
          'a',
          {
            class: 'nav-item', href: `#/${tool.id}`, dataset: { tool: tool.id },
            title: `${tool.title}${tool.shortcutLabel ? `（${tool.shortcutLabel}）` : ''}`,
            'aria-label': tool.title
          },
          tool.logoUrl
            ? h('img', { class: 'nav-item__logo', src: tool.logoUrl, alt: '', 'aria-hidden': 'true' })
            : brandMark
              ? h('span', {
                  class: brandMark.length > 2 ? 'nav-item__jd-icon nav-item__jd-icon--long' : 'nav-item__jd-icon',
                  'aria-hidden': 'true',
                  text: brandMark
                })
              : icon(tool.icon, 18),
          h('span', { class: 'nav-item__label', text: tool.title }),
          tool.shortcut ? h('kbd', { class: 'nav-item__kbd', text: String(tool.shortcut), title: tool.shortcutLabel || '' }) : null
        );
        itemsContainer.appendChild(link);
      }
      nav.appendChild(section);
    }
    syncDomestic();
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
    setActive(id) {
      activeId = id;
      for (const link of qsa('.nav-item', nav)) {
        link.classList.toggle('is-active', link.dataset.tool === id);
        if (link.dataset.tool === id) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      syncDomestic();
    },
    destroy() {
      container.replaceChildren();
    }
  };
}
