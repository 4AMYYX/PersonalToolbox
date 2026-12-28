import { h, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { currentResolvedTheme } from '../core/theme.js';

const REPOSITORY_URL = 'https://github.com/4AMYYX/PersonalToolbox/';

export function createTopbar({ container, onToggleTheme, onOpenAbout, onRestart }) {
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
    title: '关于接口测试工具箱',
    'aria-label': '关于接口测试工具箱',
    onclick: onOpenAbout
  }, icon('info', 17));

  const githubLink = h('a', {
    class: 'icon-btn topbar__github',
    href: REPOSITORY_URL,
    target: '_blank',
    rel: 'noopener noreferrer',
    title: 'GitHub 仓库',
    'aria-label': '打开 PersonalToolbox GitHub 仓库',
    'data-testid': 'github-repository',
    onclick: (event) => {
      event.preventDefault();
      void window.toolbox.shell.openExternal(REPOSITORY_URL).catch((error) => {
        console.error('[topbar] 无法打开 GitHub 仓库', error);
      });
    }
  }, icon('github', 18));

  const restartButton = h('button', {
    class: 'btn btn--sm topbar__restart',
    type: 'button',
    title: '关闭并重新启动接口测试工具箱',
    'aria-label': '重启客户端',
    'data-testid': 'restart-client',
    onclick: () => onRestart?.()
  }, icon('refresh', 14), h('span', { text: '重启客户端' }));

  function syncThemeIcon() {
    clear(themeButton);
    themeButton.appendChild(icon(currentResolvedTheme() === 'dark' ? 'sun' : 'moon', 17));
  }
  syncThemeIcon();

  container.replaceChildren(
    h(
      'div',
      { class: 'topbar__crumbs' },
      h('span', { class: 'topbar__root', text: '接口测试工具箱' }),
      icon('chevron-right', 13, 'topbar__sep'),
      current
    ),
    h(
      'div',
      { class: 'topbar__actions' },
      h('span', { class: 'status-chip' }, h('i', { class: 'status-chip__dot' }), '本地运行'),
      restartButton,
      themeButton,
      aboutButton,
      githubLink
    )
  );

  return {
    setTool(tool) {
      current.textContent = tool?.title || '首页';
    },
    syncThemeIcon
  };
}
