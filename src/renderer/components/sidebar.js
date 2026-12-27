import { h, qsa } from '../core/dom.js';
import { icon, logoMark } from '../core/icons.js';

export function createSidebar({ container, groups, version, onSearch }) {
  const nav = h('nav', { class: 'sidebar-nav', 'aria-label': '工具菜单' });
  const versionNode = h('span', { class: 'sidebar-version__label', text: `v${version}` });

  const brand = h(
    'div',
    { class: 'sidebar-brand' },
    logoMark(36),
    h(
      'div',
      { class: 'sidebar-brand__text' },
      h('strong', { text: '个人工具箱' }),
      h('span', { text: 'Personal Toolbox' })
    )
  );

  const searchButton = h(
    'button',
    { class: 'sidebar-search', type: 'button', onclick: onSearch, title: '快速跳转到工具（Ctrl+K）' },
    icon('search', 16),
    h('span', { text: '快速跳转' }),
    h('kbd', { text: 'Ctrl K' })
  );

  function renderNav() {
    nav.replaceChildren();
    for (const group of groups) {
      const section = h('div', { class: 'nav-group' });
      section.appendChild(h('div', { class: 'nav-group__title', text: group.name }));
      for (const tool of group.items) {
        const link = h(
          'a',
          { class: 'nav-item', href: `#/${tool.id}`, dataset: { tool: tool.id }, title: tool.description || tool.title },
          tool.id === 'jos-tester'
            ? h('span', { class: 'nav-item__jd-icon', 'aria-hidden': 'true', text: 'JD' })
            : icon(tool.icon, 18),
          h('span', { class: 'nav-item__label', text: tool.title }),
          tool.shortcut ? h('kbd', { class: 'nav-item__kbd', text: String(tool.shortcut), title: tool.shortcutLabel || '' }) : null
        );
        section.appendChild(link);
      }
      nav.appendChild(section);
    }
  }

  const footer = h(
    'div',
    { class: 'sidebar-footer' },
    h(
      'a',
      { class: 'sidebar-version', href: '#/about', title: '查看版本信息' },
      h('i', { class: 'sidebar-version__dot' }),
      versionNode
    ),
    h('a', { class: 'icon-btn', href: '#/settings', title: '设置', 'aria-label': '设置' }, icon('settings', 17))
  );

  container.replaceChildren(brand, searchButton, nav, footer);
  renderNav();

  return {
    setActive(id) {
      for (const link of qsa('.nav-item', nav)) {
        link.classList.toggle('is-active', link.dataset.tool === id);
      }
    },
    destroy() {
      container.replaceChildren();
    }
  };
}
