import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { store } from '../../core/store.js';
import { setTheme } from '../../core/theme.js';
import { toast } from '../../core/toast.js';
import { confirmDialog } from '../../core/modal.js';
import { formatBytes } from '../../core/format.js';
import { getDefaultRendererPlatform } from '../../../platforms/renderer-registry.js';
import { NAVIGATION_DIRECTORIES } from '../../../shared/navigation.js';

const activePlatform = getDefaultRendererPlatform();
const DEFAULT_JOS_PARAMETER_CONFIG = activePlatform.parameterConfig.default;
const validateJosParameterConfig = activePlatform.parameterConfig.validate;
const DEFAULT_ADDRESS_CONFIG = activePlatform.addressConfig.default;
const validateAddressConfig = activePlatform.addressConfig.validate;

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
  group: '环境管理',
  sidebar: false,
  icon: 'settings',
  order: 900,
  description: '环境变量、外观、本地数据与快捷键',
  keywords: ['设置', '主题', '数据', '清除', '环境变量', '密钥'],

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
        h('p', { text: '凭据与完整请求历史加密保存；接口草稿和历史索引保存在本机 JSON 文件中。' })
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

    /* ---------- SP-API 参数生成配置 ---------- */
    const initialParameterConfig = structuredClone(store.settings.jos?.parameterConfig || DEFAULT_JOS_PARAMETER_CONFIG);
    const activePlatformConfig = initialParameterConfig.platforms?.[activePlatform.id];
    if (activePlatformConfig && !Array.isArray(activePlatformConfig.authorizationFieldIds)) {
      activePlatformConfig.authorizationFieldIds = [
        ...DEFAULT_JOS_PARAMETER_CONFIG.platforms[activePlatform.id].authorizationFieldIds
      ];
    }
    const parameterConfigEditor = h('textarea', {
      class: 'settings-json-editor',
      spellcheck: 'false',
      autocomplete: 'off',
      'aria-label': '京东 SP-API 参数生成配置 JSON',
      'data-testid': 'jos-parameter-config-editor',
      value: JSON.stringify(initialParameterConfig, null, 2)
    });
    const parameterConfigError = h('p', { class: 'settings-json-error', hidden: true, role: 'alert' });
    const parameterConfigCard = h(
      'section',
      { class: 'card card--pad settings-card settings-config-card' },
      h('div', { class: 'settings-card__head' },
        h('h2', { text: 'SP-API 参数生成配置' }),
        h('p', { text: '编辑平台授权字段、请求头、接口默认 Query 与 Content-Type。保存前会校验结构；保存后立即作为接口参数生成规则使用。' })
      ),
      parameterConfigEditor,
      parameterConfigError,
      h('div', { class: 'settings-config-actions' },
        h('button', {
          class: 'btn btn--sm',
          type: 'button',
          'data-testid': 'jos-parameter-config-reset',
          onclick: () => {
            parameterConfigEditor.value = JSON.stringify(DEFAULT_JOS_PARAMETER_CONFIG, null, 2);
            parameterConfigError.hidden = true;
          }
        }, icon('refresh', 14), h('span', { text: '恢复默认 JSON' })),
        h('button', {
          class: 'btn btn--primary btn--sm',
          type: 'button',
          'data-testid': 'jos-parameter-config-save',
          onclick: () => {
            try {
              const parsed = JSON.parse(parameterConfigEditor.value);
              validateJosParameterConfig(parsed);
              store.setSettings({ jos: { parameterConfig: parsed } });
              parameterConfigEditor.value = JSON.stringify(parsed, null, 2);
              parameterConfigError.hidden = true;
              toast('参数生成配置已保存并立即生效', { tone: 'success' });
            } catch (error) {
              parameterConfigError.textContent = error instanceof SyntaxError
                ? `JSON 格式错误：${error.message}`
                : `配置校验失败：${error.message || error}`;
              parameterConfigError.hidden = false;
              toast('参数生成配置未保存，请检查提示', { tone: 'error' });
            }
          }
        }, icon('save', 14), h('span', { text: '保存配置' }))
      )
    );

    /* ---------- 平台地址与接口目录配置 ---------- */
    const initialAddressConfig = structuredClone(store.settings.jos?.addressConfig || DEFAULT_ADDRESS_CONFIG);
    const addressConfigEditor = h('textarea', {
      class: 'settings-json-editor',
      spellcheck: 'false',
      autocomplete: 'off',
      'aria-label': '平台地址与接口目录 JSON',
      'data-testid': 'platform-address-config-editor',
      value: JSON.stringify(initialAddressConfig, null, 2)
    });
    const addressConfigError = h('p', { class: 'settings-json-error', hidden: true, role: 'alert' });
    const addressConfigCard = h(
      'section',
      { class: 'card card--pad settings-card settings-config-card' },
      h('div', { class: 'settings-card__head' },
        h('h2', { text: '平台地址与接口目录配置' }),
        h('p', { text: '配置平台环境网关与接口目录。接口以英文名称为键；保存后立即驱动接口下拉框、请求地址和 API 链接。' })
      ),
      addressConfigEditor,
      addressConfigError,
      h('div', { class: 'settings-config-actions' },
        h('button', {
          class: 'btn btn--sm',
          type: 'button',
          'data-testid': 'platform-address-config-reset',
          onclick: () => {
            addressConfigEditor.value = JSON.stringify(DEFAULT_ADDRESS_CONFIG, null, 2);
            addressConfigError.hidden = true;
          }
        }, icon('refresh', 14), h('span', { text: '恢复默认 JSON' })),
        h('button', {
          class: 'btn btn--primary btn--sm',
          type: 'button',
          'data-testid': 'platform-address-config-save',
          onclick: () => {
            try {
              const parsed = JSON.parse(addressConfigEditor.value);
              validateAddressConfig(parsed);
              for (const platformId of [activePlatform.id]) {
                if (!parsed.platforms[platformId]) throw new Error(`缺少已启用平台配置：${platformId}`);
              }
              store.setSettings({ jos: { addressConfig: parsed } });
              addressConfigEditor.value = JSON.stringify(parsed, null, 2);
              addressConfigError.hidden = true;
              toast('平台地址与接口配置已保存并立即生效', { tone: 'success' });
            } catch (error) {
              addressConfigError.textContent = error instanceof SyntaxError
                ? `JSON 格式错误：${error.message}`
                : `配置校验失败：${error.message || error}`;
              addressConfigError.hidden = false;
              toast('地址配置未保存，请检查提示', { tone: 'error' });
            }
          }
        }, icon('save', 14), h('span', { text: '保存配置' }))
      )
    );

    /* ---------- 快捷键 ---------- */
    const shortcuts = [
      ['Ctrl K', '打开快速跳转'],
      ...NAVIGATION_DIRECTORIES.filter(item => item.shortcutLabel).map(item => [item.shortcutLabel, `展开/折叠${item.label}`]),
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
      addressConfigCard,
      parameterConfigCard,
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
