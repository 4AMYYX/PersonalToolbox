import { h, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { currentResolvedTheme } from '../core/theme.js';

export function createTopbar({ container, onToggleTheme, onOpenAbout }) {
  const current = h('span', { class: 'topbar__current', text: '首页' });

  const themeButton = h('button', {
    class: 'icon-btn',
    type: 'button',
    title: '切换深浅色主题',
    'aria-label': '切换深浅色主题',
    onclick: () => {
      onToggleTheme();
      syncThemeIcon();
    }
  });

  const aboutButton = h('button', {
    class: 'icon-btn',
    type: 'button',
    title: '关于个人工具箱',
    'aria-label': '关于个人工具箱',
    onclick: onOpenAbout
  }, icon('info', 17));

  function syncThemeIcon() {
    clear(themeButton);
    themeButton.appendChild(icon(currentResolvedTheme() === 'dark' ? 'sun' : 'moon', 17));
  }
  syncThemeIcon();

  container.replaceChildren(
    h(
      'div',
      { class: 'topbar__crumbs' },
      h('span', { class: 'topbar__root', text: '个人工具箱' }),
      icon('chevron-right', 13, 'topbar__sep'),
      current
    ),
    h(
      'div',
      { class: 'topbar__actions' },
      h('span', { class: 'status-chip' }, h('i', { class: 'status-chip__dot' }), '本地运行'),
      themeButton,
      aboutButton
    )
  );

  return {
    setTool(tool) {
      current.textContent = tool?.title || '首页';
    },
    syncThemeIcon
  };
}
