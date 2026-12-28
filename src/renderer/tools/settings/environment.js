import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { confirmDialog } from '../../core/modal.js';
import { invalidateEnvironment } from '../../core/environment-input.js';

export function environmentSettingsCard() {
  const body = h('div', { class: 'env-manager', 'data-no-env': '' });
  const card = h('section', { class: 'card card--pad settings-card' },
    h('div', { class: 'settings-card__head' }, h('h2', { text: '环境变量管理' }),
      h('p', { text: '管理可在工具和请求中引用的变量。输入 { 即可选择当前环境的变量。' })), body);
  let data = null;
  const call = (action, input) => window.toolbox.environment.action(action, input);
  async function refresh(action = 'list', input = {}) {
    try {
      data = await call(action, input);
      invalidateEnvironment(); render();
    } catch (error) {
      if (!data) body.replaceChildren(h('p', { role: 'alert', text: '环境变量加载失败，请重试。' }),
        h('button', { class: 'btn btn--sm', type: 'button', text: '重新加载', onclick: () => void refresh() }));
      else toast(error.message || '环境操作失败', { tone: 'error' });
    }
  }
  const button = (label, fn, glyph) => h('button', { class: 'btn btn--sm', type: 'button', onclick: fn },
    glyph ? icon(glyph, 14) : null, label);
  function render() {
    if (!data) return;
    const env = data.environments.find(e => e.id === data.active);
    const select = h('select', { class: 'select', 'aria-label': '当前环境', onchange: () => void refresh('select', { envId: select.value }) },
      ...data.environments.map(e => h('option', { value: e.id, text: e.name })));
    select.value = data.active;
    const editor = h('div', { class: 'env-editor', hidden: true });
    function editEnvironment(existing = null) {
      const name = h('input', { class: 'input', value: existing?.name || '', placeholder: '环境名称' });
      editor.hidden = false;
      editor.replaceChildren(h('label', {}, '环境名称', name),
        button('保存', () => void refresh('save-env', { envId: existing?.id, name: name.value })),
        button('取消', () => { editor.hidden = true; }));
      name.focus();
    }
    function editVariable(existing = null) {
      const name = h('input', { class: 'input', value: existing?.name || '', placeholder: 'apiSecret' });
      const secret = h('input', { type: 'checkbox', checked: existing ? existing.secret : true });
      const value = h('input', { class: 'input', type: 'password', autocomplete: 'off',
        placeholder: existing?.secret ? '留空保留原密钥' : '输入变量值' });
      let changed = false;
      value.addEventListener('input', () => { changed = true; });
      const reveal = button('显示', async () => {
        if (value.type === 'text') { value.type = 'password'; reveal.textContent = '显示'; return; }
        if (existing && !changed) {
          try { value.value = await call('reveal', { envId: env.id, name: existing.name }); }
          catch (error) { toast(error.message, { tone: 'error' }); return; }
        }
        value.type = 'text'; reveal.textContent = '隐藏';
      });
      editor.hidden = false;
      editor.replaceChildren(h('label', {}, '变量名', name), h('label', {}, '变量值', value),
        h('label', { class: 'checkbox' }, secret, '敏感变量'), reveal,
        button('保存变量', () => void refresh('save-var', { envId: env.id, oldName: existing?.name, name: name.value.trim(),
          secret: secret.checked, value: value.value, keepValue: Boolean(existing && !changed) })),
        button('取消', () => { editor.hidden = true; }));
      if (existing && !existing.secret) {
        void call('reveal', { envId: env.id, name: existing.name }).then(v => { if (!changed) value.value = v; })
          .catch(error => toast(error.message, { tone: 'error' }));
      }
      name.focus();
    }
    const remove = async (title, action, input) => {
      if (await confirmDialog({ title, description: '删除后引用此变量或环境的操作可能失败。', confirmText: '删除', danger: true }))
        await refresh(action, input);
    };
    body.replaceChildren(h('div', { class: 'env-manager__toolbar' }, select,
      button('新增环境', () => editEnvironment()), button('重命名', () => editEnvironment(env)),
      button('删除环境', () => void remove('删除环境？', 'delete-env', { envId: env.id }))),
      h('div', { class: 'env-manager__list' }, ...(env.variables.length ? [] : [h('p', { class: 'env-manager__empty', text: '当前环境暂无变量，点击下方新增变量。' })]), ...env.variables.map(v => h('div', { class: 'env-manager__row' },
        h('code', { text: '{' + v.name + '}' }), h('span', { text: v.secret ? '敏感变量' : '普通变量' }),
        button('编辑', () => editVariable(v)), button('删除', () => void remove('删除变量？', 'delete-var', { envId: env.id, name: v.name }))))),
      button('新增变量', () => editVariable(), 'plus'), editor);
  }
  void refresh();
  return card;
}
