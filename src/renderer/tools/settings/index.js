import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { store } from '../../core/store.js';
import { setTheme } from '../../core/theme.js';
import { toast } from '../../core/toast.js';
import { confirmDialog } from '../../core/modal.js';
import { formatBytes } from '../../core/format.js';

function infoRow(label, value, action) {
  return h(
    'div',
    { class: 'info-row' },
    h('span', { class: 'info-row__label', text: label }),
    h('span', { class: 'info-row__value' }, value),
    action || null
  );
}

export default {
  id: 'settings',
  title: '设置',
  group: '系统',
  icon: 'settings',
  order: 900,
  shortcut: 4,
  description: '外观、本地数据与快捷键',
  keywords: ['设置', '主题', '数据', '清除'],

  async mount(container) {
    let info = {
      path: store.dataPath,
      size: 0,
      encryptionAvailable: store.encryptionAvailable,
      credentialsStored: store.credentialsStored,
      historyCount: store.history.length
    };
    try {
      info = { ...info, ...(await window.toolbox.state.dataInfo()) };
    } catch {
      /* 数据信息读取失败不影响页面 */
    }

    /* ---------- 外观 ---------- */
    const themeButtons = [];
    const themeGrid = h(
      'div',
      { class: 'theme-options' },
      ...[
        { value: 'system', icon: 'monitor', title: '跟随系统', desc: '随 Windows 深浅色自动切换' },
        { value: 'light', icon: 'sun', title: '浅色', desc: '明亮清爽，适合白天' },
        { value: 'dark', icon: 'moon', title: '深色', desc: '低亮度，夜间更舒适' }
      ].map((option) => {
        const button = h(
          'button',
          {
            class: `theme-option ${store.settings.theme === option.value ? 'is-active' : ''}`,
            type: 'button',
            onclick: () => {
              setTheme(option.value);
              for (const item of themeButtons) item.button.classList.toggle('is-active', item.value === option.value);
            }
          },
          icon(option.icon, 18),
          h('span', { class: 'theme-option__title', text: option.title }),
          h('span', { class: 'theme-option__desc', text: option.desc }),
          h('span', { class: 'theme-option__check' }, icon('check', 12))
        );
        themeButtons.push({ button, value: option.value });
        return button;
      })
    );

    /* ---------- 本地数据 ---------- */
    const dataCard = h(
      'section',
      { class: 'card card--pad settings-card' },
      h(
        'div',
        { class: 'settings-card__head' },
        h('h2', { text: '本地数据' }),
        h('p', { text: '凭据加密保存在系统用户目录；草稿与请求历史为明文 JSON，仅本机可读。' })
      ),
      h(
        'div',
        { class: 'info-list' },
        infoRow(
          '存储位置',
          h('code', { class: 'info-code', text: info.path || '—' }),
          h('button', {
            class: 'btn btn--sm',
            type: 'button',
            onclick: async () => {
              try {
                await window.toolbox.app.openDataDir();
              } catch (error) {
                toast('打开失败：' + error.message, { tone: 'error' });
              }
            },
            text: '打开目录'
          })
        ),
        infoRow(
          '凭据加密',
          h(
            'span',
            { class: 'inline-status' },
            h('span', {
              class: `badge ${info.encryptionAvailable ? 'badge--brand' : 'badge--outline'}`,
              text: info.encryptionAvailable ? 'DPAPI 已启用' : '不可用'
            }),
            h('span', { text: info.encryptionAvailable ? '由 Windows 系统密钥加密' : '将回退为明文存储' })
          )
        ),
        infoRow('已保存凭据', h('span', { text: info.credentialsStored ? '是（本机加密）' : '否' })),
        infoRow('请求历史', h('span', { text: `${info.historyCount || 0} 条（最多 20 条）` })),
        infoRow('数据文件大小', h('span', { text: formatBytes(info.size || 0) }))
      ),
      h(
        'div',
        { class: 'danger-zone' },
        h(
          'div',
          {},
          h('strong', { text: '清除本机数据' }),
          h('p', { text: '删除凭据、草稿、请求历史与全部设置，操作不可撤销。' })
        ),
        h('button', {
          class: 'btn btn--danger btn--sm',
          type: 'button',
          onclick: async () => {
            const confirmed = await confirmDialog({
              title: '清除本机数据？',
              description: '凭据、草稿、请求历史与设置都会被删除，客户端会重启界面。此操作不可撤销。',
              confirmText: '清除并重启',
              danger: true
            });
            if (!confirmed) return;
            await store.clearAll();
            toast('数据已清除，正在重启界面…', { tone: 'success' });
            setTimeout(() => location.reload(), 600);
          },
          text: '清除数据'
        })
      )
    );

    /* ---------- 快捷键 ---------- */
    const shortcuts = [
      ['Ctrl K', '打开快速跳转'],
      ['Ctrl 1', '首页'],
      ['Ctrl 2', '京东 SP-API 平台'],
      ['Ctrl 3', 'JSON 工具'],
      ['Ctrl 4', '设置'],
      ['Ctrl Enter', '在请求报文中发送'],
      ['Esc', '关闭抽屉 / 弹窗']
    ];
    const shortcutCard = h(
      'section',
      { class: 'card card--pad settings-card' },
      h('div', { class: 'settings-card__head' }, h('h2', { text: '快捷键' }), h('p', { text: '菜单栏（Alt）也提供同样的入口。' })),
      h(
        'div',
        { class: 'shortcut-grid' },
        ...shortcuts.map(([key, label]) =>
          h('div', { class: 'shortcut-row' }, h('kbd', { text: key }), h('span', { text: label }))
        )
      )
    );

    const page = h(
      'div',
      { class: 'page settings-page' },
      h(
        'header',
        { class: 'page-head' },
        h(
          'div',
          { class: 'page-head__main' },
          h('span', { class: 'page-head__icon' }, icon('settings', 20)),
          h('div', {}, h('h1', { text: '设置' }), h('p', { text: '外观、本地数据与使用偏好。' }))
        ),
        h('a', { class: 'btn btn--sm', href: '#/about' }, icon('info', 14), h('span', { text: '关于' }))
      ),
      h(
        'section',
        { class: 'card card--pad settings-card' },
        h('div', { class: 'settings-card__head' }, h('h2', { text: '外观' }), h('p', { text: '主题切换会立即生效，并同步系统标题栏。' })),
        themeGrid
      ),
      dataCard,
      shortcutCard,
      h(
        'p',
        { class: 'settings-footnote' },
        `个人工具箱 v${store.version} · 数据保存在本机`,
        h('a', { href: '#/about', text: '查看构建信息' })
      )
    );

    container.appendChild(page);
    return null;
  }
};
