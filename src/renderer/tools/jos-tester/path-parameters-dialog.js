import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { getPathParameterFields, fillPathParameters } from '../../../shared/path-parameters.js';

/** Independent dialog: field names come from the template and cannot be edited. */
export function createPathParametersDialog() {
  let dismiss = null;

  function open({ template, url }) {
    dismiss?.();
    const fields = getPathParameterFields(template, url);
    return new Promise((resolve) => {
      const previousFocus = document.activeElement;
      const overlay = h('div', { class: 'modal-overlay jos-path-dialog', 'data-testid': 'jos-path-dialog' });
      const warning = h('p', { class: 'jos-path-dialog__error', role: 'alert', hidden: true, 'data-testid': 'jos-path-error' });
      const rows = fields.map(({ key, value }) => {
        const id = `path-${crypto.randomUUID()}`;
        const input = h('input', {
          id, class: 'input', type: 'text', value, autocomplete: 'off', spellcheck: 'false',
          'aria-label': key, 'data-path-field': key, placeholder: '请输入实际值'
        });
        input.addEventListener('input', () => { warning.hidden = true; input.removeAttribute('aria-invalid'); });
        const row = h('div', { class: 'jos-path-dialog__row' },
          h('label', { for: id, class: 'jos-path-dialog__name' }, h('code', { text: key })), input);
        return { key, input, row };
      });
      let finished = false;
      const finish = (result = null) => {
        if (finished) return;
        finished = true;
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        dismiss = null;
        previousFocus?.isConnected && previousFocus.focus();
        resolve(result);
      };
      const onKey = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopPropagation(); finish();
        }
      };
      const form = h('form', {
        class: 'modal-card jos-path-dialog__card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '填写路径参数',
        onsubmit: (event) => {
          event.preventDefault();
          try {
            const values = rows.map(({ key, input }) => ({ key, value: input.value }));
            finish(fillPathParameters(template, url, values));
          } catch (error) {
            warning.textContent = error.message;
            warning.hidden = false;
            const invalid = rows.find(({ key }) => error.message.includes(key)) || rows[0];
            invalid?.input.setAttribute('aria-invalid', 'true');
            invalid?.input.focus();
          }
        }
      },
      h('div', { class: 'modal-card__head' }, h('h2', { text: '填写路径参数' }),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: () => finish() }, icon('close', 16))),
      h('p', { class: 'modal-card__desc', text: '填写实际值后应用到请求地址，核对后再点击发送。' }),
      h('div', { class: 'jos-path-dialog__fields' }, ...rows.map(({ row }) => row)), warning,
      h('div', { class: 'modal-card__actions' },
        h('button', { class: 'btn btn--ghost', type: 'button', 'data-testid': 'jos-path-cancel', onclick: () => finish(), text: '取消' }),
        h('button', { class: 'btn btn--primary', type: 'submit', 'data-testid': 'jos-path-apply', text: '应用到地址' })));
      overlay.appendChild(form);
      document.body.appendChild(overlay);
      document.addEventListener('keydown', onKey);
      overlay.addEventListener('click', (event) => { if (event.target === overlay) finish(); });
      dismiss = () => finish();
      requestAnimationFrame(() => {
        if (finished) return;
        overlay.classList.add('is-open');
        (rows.find(({ input }) => !input.value.trim()) || rows[0])?.input.focus();
      });
    });
  }

  return { open, destroy: () => dismiss?.() };
}
