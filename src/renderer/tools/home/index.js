import { h } from '../../core/dom.js';
import { icon, logoMark } from '../../core/icons.js';
import { store } from '../../core/store.js';
import { getVisibleTools } from '../../core/registry.js';
import { formatRelative, truncate } from '../../core/format.js';

const ACCENTS = {
  'jos-tester': '#e1251b',
  'json-tool': '#0ea5e9'
};

function historyTone(status) {
  if (status >= 200 && status < 300) return 'ok';
  if (status >= 500 || status === 0) return 'err';
  return 'warn';
}

function sectionHead(title, description, extra) {
  return h(
    'div',
    { class: 'section-head' },
    h('div', {}, h('h2', { text: title }), description ? h('p', { text: description }) : null),
    extra || null
  );
}

function toolCard(tool) {
  return h(
    'a',
    {
      class: 'tool-card',
      href: `#/${tool.id}`,
      style: { '--accent': ACCENTS[tool.id] || 'var(--brand)' }
    },
    h(
      'div',
      { class: 'tool-card__head' },
      h('span', { class: 'tool-card__icon' }, icon(tool.icon, 21)),
      h('span', { class: 'badge badge--outline', text: tool.group })
    ),
    h('h3', { text: tool.title }),
    h('p', { text: tool.description || '' }),
    h('div', { class: 'tool-card__foot' }, h('span', { text: '打开工具' }), icon('arrow-right', 15))
  );
}

function heroVisual() {
  return h(
    'div',
    { class: 'hero__visual', 'aria-hidden': 'true' },
    h('span', { class: 'hero__halo hero__halo--one' }),
    h('span', { class: 'hero__halo hero__halo--two' }),
    h('div', { class: 'hero__logo' }, logoMark(108)),
    h('span', { class: 'hero__chip hero__chip--one' }, icon('key', 13), 'JOS 签名'),
    h('span', { class: 'hero__chip hero__chip--two' }, icon('shield', 13), 'DPAPI 加密'),
    h('span', { class: 'hero__chip hero__chip--three' }, icon('terminal', 13), 'Ctrl K')
  );
}

export default {
  id: 'home',
  title: '首页',
  group: '工作台',
  icon: 'home',
  order: 0,
  shortcut: 1,
  description: '工具总览与快捷入口',
  keywords: ['首页', '工作台', '工具'],

  mount(container, ctx) {
    const workTools = getVisibleTools().filter((tool) => tool.group !== '系统' && tool.id !== 'home');
    const recent = store.history.slice(0, 3);

    const hero = h(
      'section',
      { class: 'hero' },
      h(
        'div',
        { class: 'hero__content' },
        h(
          'div',
          { class: 'hero__eyebrow' },
          h('span', { class: 'badge badge--brand', text: `v${store.version}` }),
          h('span', { text: '本地优先 · 数据不出机' })
        ),
        h('h1', { text: '个人工具箱' }),
        h('p', {
          text: '把常用的小工具收进一个窗口。接口调试、文本处理都在本地完成，凭据与草稿只保存在这台电脑上。'
        }),
        h(
          'div',
          { class: 'hero__actions' },
          h(
            'a',
            { class: 'btn btn--primary btn--lg', href: '#/jos-tester' },
            icon('zap', 16),
            h('span', { text: '打开京东 SP-API 平台' })
          ),
          h(
            'button',
            { class: 'btn btn--lg', type: 'button', onclick: () => ctx.router.go('json-tool') },
            icon('braces', 16),
            h('span', { text: 'JSON 工具' })
          )
        ),
        h(
          'div',
          { class: 'hero__meta' },
          h('span', {}, icon('shield', 13), 'AppSecret 本地加密'),
          h('span', {}, icon('history', 13), '最近 20 次请求'),
          h('span', {}, icon('box', 13), `v${store.version} · 单机版`)
        )
      ),
      heroVisual()
    );

    const cards = h(
      'div',
      { class: 'tool-grid' },
      ...workTools.map(toolCard),
      h(
        'div',
        { class: 'tool-card tool-card--dashed' },
        h('span', { class: 'tool-card__icon tool-card__icon--ghost' }, icon('sparkles', 21)),
        h('h3', { text: '更多工具位' }),
        h('p', { text: '新增一个工具目录与 manifest，菜单、首页卡片和快捷键会自动就绪。' }),
        h('div', { class: 'tool-card__foot tool-card__foot--muted' }, h('span', { text: 'docs/ADD_A_TOOL.md' }))
      )
    );

    const activity = recent.length
      ? h(
          'div',
          { class: 'activity-list' },
          ...recent.map((entry) =>
            h(
              'button',
              {
                class: 'activity-item',
                type: 'button',
                onclick: () => ctx.router.go('jos-tester')
              },
              h('span', { class: `activity-item__dot activity-item__dot--${historyTone(Number(entry.status))}` }),
              h(
                'span',
                { class: 'activity-item__main' },
                h('strong', { text: entry.apiName || entry.apiId || '接口请求' }),
                h('span', { class: 'mono', text: truncate(entry.url || '', 86) })
              ),
              h(
                'span',
                { class: 'activity-item__meta' },
                h('span', {
                  class: `pill pill--${historyTone(Number(entry.status))}`,
                  text: entry.status ? String(entry.status) : '失败'
                }),
                h('span', { text: formatRelative(entry.at) })
              )
            )
          )
        )
      : h(
          'div',
          { class: 'getting-started' },
          h(
            'div',
            { class: 'step' },
            h('span', { class: 'step__index', text: '1' }),
            h('div', {}, h('strong', { text: '填写凭据' }), h('p', { text: '打开京东工具右侧抽屉，填入 Token、AppKey 与 AppSecret。' }))
          ),
          h(
            'div',
            { class: 'step' },
            h('span', { class: 'step__index', text: '2' }),
            h('div', {}, h('strong', { text: '选择接口并填充示例' }), h('p', { text: '选择接口后会自动带出方法、后缀与示例报文。' }))
          ),
          h(
            'div',
            { class: 'step' },
            h('span', { class: 'step__index', text: '3' }),
            h('div', {}, h('strong', { text: '发送并查看响应' }), h('p', { text: 'Ctrl+Enter 发送，响应支持高亮、折叠、复制与保存。' }))
          )
        );

    const page = h(
      'div',
      { class: 'page home-page' },
      hero,
      h('section', { class: 'home-section' }, sectionHead('全部工具', '随取随用，后续会持续加入新的小工具', h('span', { class: 'count-chip', text: `${workTools.length} 个` })), cards),
      h(
        'section',
        { class: 'home-section' },
        sectionHead(recent.length ? '最近请求' : '快速上手', recent.length ? '来自京东 SP-API 平台调试' : '三步开始第一次调试'),
        activity
      ),
      h(
        'div',
        { class: 'home-tips' },
        h('span', {}, h('kbd', { text: 'Ctrl K' }), '快速跳转工具'),
        h('span', {}, h('kbd', { text: 'Ctrl 1-5' }), '按编号切换页面'),
        h('span', {}, h('kbd', { text: 'Ctrl Enter' }), '在报文编辑器中发送'),
        h('span', { class: 'home-tips__spacer' }),
        h('span', { class: 'home-tips__privacy' }, icon('lock', 12), '所有数据仅存本机')
      )
    );

    container.appendChild(page);
    return null;
  }
};
