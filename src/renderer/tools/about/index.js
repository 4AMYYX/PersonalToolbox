import { h } from '../../core/dom.js';
import { icon, logoMark } from '../../core/icons.js';
import { store } from '../../core/store.js';
import { toast } from '../../core/toast.js';
import { formatDateTime } from '../../core/format.js';

function buildTimeText(builtAt) {
  if (!builtAt) return '开发模式（未注入构建信息）';
  const date = new Date(builtAt);
  return Number.isNaN(date.getTime()) ? String(builtAt) : formatDateTime(date.getTime());
}

function infoRow(label, value, mono = false) {
  return h(
    'div',
    { class: 'about-row' },
    h('span', { class: 'about-row__label', text: label }),
    h('span', { class: `about-row__value ${mono ? 'mono' : ''}`.trim(), text: value || '—' })
  );
}

export default {
  id: 'about',
  title: '关于',
  group: '系统',
  icon: 'info',
  order: 910,
  shortcut: 5,
  hidden: true,
  description: '版本、构建信息与开源许可',
  keywords: ['关于', '版本', '构建'],

  mount(container) {
    const info = store.appInfo || {};
    const version = info.version || store.version;

    const page = h(
      'div',
      { class: 'page about-page' },
      h(
        'section',
        { class: 'about-hero card' },
        h('div', { class: 'about-hero__logo' }, logoMark(72)),
        h(
          'div',
          { class: 'about-hero__main' },
          h(
            'div',
            { class: 'about-hero__title' },
            h('h1', { text: '个人工具箱' }),
            h('span', { class: 'badge badge--brand', text: `v${version}` }),
            h('span', { class: 'badge badge--outline', text: info.channel === 'stable' ? '正式版' : '开发版' })
          ),
          h('p', {
            text: '一个可扩展的本地桌面工具箱：接口调试、文本处理与后续更多个人工具。数据默认只保存在本机。'
          }),
          h(
            'div',
            { class: 'about-hero__chips' },
            h('span', {}, icon('layers', 13), 'Electron'),
            h('span', {}, icon('code', 13), '原生 ES Modules'),
            h('span', {}, icon('shield', 13), '上下文隔离'),
            h('span', {}, icon('lock', 13), 'DPAPI 加密')
          ),
          h(
            'div',
            { class: 'about-hero__actions' },
            h('button', {
              class: 'btn btn--sm',
              type: 'button',
              onclick: async () => {
                try {
                  await window.toolbox.app.openDataDir();
                } catch (error) {
                  toast('打开失败：' + error.message, { tone: 'error' });
                }
              }
            }, icon('folder', 14), h('span', { text: '打开数据目录' })),
            h('button', {
              class: 'btn btn--sm',
              type: 'button',
              onclick: async () => {
                try {
                  await window.toolbox.app.openLogDir();
                } catch (error) {
                  toast('打开失败：' + error.message, { tone: 'error' });
                }
              }
            }, icon('terminal', 14), h('span', { text: '打开日志目录' })),
            h('a', { class: 'btn btn--sm', href: '#/settings' }, icon('settings', 14), h('span', { text: '设置' }))
          )
        )
      ),
      h(
        'div',
        { class: 'about-grid' },
        h(
          'section',
          { class: 'card card--pad about-card' },
          h('h2', { text: '构建信息' }),
          h(
            'div',
            { class: 'about-rows' },
            infoRow('版本', `v${version}`, true),
            infoRow('构建时间', buildTimeText(info.builtAt)),
            infoRow('Commit', info.commit || 'dev', true),
            infoRow('发布通道', info.channel || 'dev'),
            infoRow('Electron', info.electron, true),
            infoRow('Chromium', info.chrome, true),
            infoRow('Node.js', info.node, true),
            infoRow('平台', `${info.platform || 'unknown'} · ${info.arch || ''}`, true),
            infoRow('安装模式', info.isPackaged ? '已打包安装' : '开发模式')
          )
        ),
        h(
          'section',
          { class: 'card card--pad about-card' },
          h('h2', { text: '数据与隐私' }),
          h(
            'div',
            { class: 'about-rows' },
            infoRow('存储位置', info.userDataPath || '—', true),
            infoRow('凭据', '有则使用系统 DPAPI 加密落盘'),
            infoRow('请求历史', '最多 20 条，包含发送时的报文'),
            infoRow('网络', '仅在你点击发送时访问接口域名'),
            infoRow('遥测', '无任何统计数据上报')
          ),
          h('p', {
            class: 'about-note',
            text: '提示：完整且合法的京东报文一旦发送就会产生真实运单与费用，请在生产环境谨慎操作。'
          })
        ),
        h(
          'section',
          { class: 'card card--pad about-card about-card--wide' },
          h('h2', { text: '开源许可' }),
          h('p', {
            class: 'about-license',
            text: '本项目基于 MIT License 发布，可自由使用、修改与分发；京东、JOS、SP-API 等名称与商标归其权利人所有。'
          }),
          h(
            'div',
            { class: 'about-license__meta' },
            h('span', {}, h('strong', { text: 'PersonalToolbox' }), ` v${version}`),
            h('span', { text: 'Copyright © 2026 YYYYX' }),
            h('span', { text: 'MIT License' })
          )
        )
      ),
      h(
        'footer',
        { class: 'about-footer' },
        h('span', { text: '个人工具箱 · 本地运行' }),
        h('span', { text: 'Electron + 原生前端 · MIT License' })
      )
    );

    container.appendChild(page);
    return null;
  }
};
