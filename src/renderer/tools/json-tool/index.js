import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { copyText } from '../../core/clipboard.js';
import { byteLength, debounce, formatBytes } from '../../core/format.js';
import { highlightJson, jsonErrorSummary } from '../../core/json.js';
import { renderJsonTree } from '../../core/json-tree.js';

const SAMPLE = {
  name: '个人工具箱',
  version: '1.0.0',
  local: true,
  tools: ['京东 SP-API 平台', 'JSON 工具'],
  features: { signing: 'MD5', storage: 'DPAPI', theme: ['light', 'dark'] }
};

export default {
  id: 'json-tool',
  title: 'JSON 工具',
  group: '文本工具',
  icon: 'braces',
  order: 30,
  shortcut: 3,
  description: '格式化、压缩与校验 JSON，支持一键复制和保存',
  keywords: ['json', '格式化', '压缩', '校验', '文本'],
  fixedViewport: false,

  mount(container) {
    const input = h('textarea', {
      class: 'json-editor',
      spellcheck: 'false',
      placeholder: '在这里粘贴 JSON…\n\n支持 Ctrl+Enter 格式化，输出区可复制或保存为文件。'
    });
    const output = h('pre', { class: 'code json-output' });
    const outputTree = h('div', { class: 'json-tree-host json-output-tree', hidden: true });
    const outputMeta = h('span', { class: 'panel__meta' });
    const outputEmpty = h(
      'div',
      { class: 'empty json-output-empty' },
      h('span', { class: 'empty__icon' }, icon('braces', 20)),
      h('strong', { text: '等待格式化' }),
      h('span', { text: '点击「格式化」或按 Ctrl+Enter，结果会显示在这里。' })
    );
    const status = h('span', { class: 'json-status json-status--idle' }, icon('dot', 13), h('span', { text: '等待输入' }));
    const indentSelect = h(
      'select',
      { class: 'select json-indent', title: '缩进' },
      h('option', { value: '2', text: '2 空格' }),
      h('option', { value: '4', text: '4 空格' })
    );

    let outputText = '';
    let hasOutput = false;

    function setStatus(tone, text) {
      status.className = `json-status json-status--${tone}`;
      status.replaceChildren(icon(tone === 'ok' ? 'check-circle' : tone === 'error' ? 'x-circle' : 'dot', 13), h('span', { text }));
    }

    function tryParse() {
      try {
        return { ok: true, data: JSON.parse(input.value) };
      } catch (error) {
        return { ok: false, error };
      }
    }

    function updateValidation() {
      if (!input.value.trim()) {
        setStatus('idle', '等待输入');
        return;
      }
      const parsed = tryParse();
      if (parsed.ok) {
        setStatus('ok', `JSON 有效 · ${formatBytes(byteLength(input.value))} · ${input.value.split('\n').length} 行`);
      } else {
        setStatus('error', `JSON 无效 · ${jsonErrorSummary(parsed.error, input.value)}`);
      }
    }
    const updateValidationSoon = debounce(updateValidation, 180);

    function renderOutput(text, { folded = false, data = null } = {}) {
      outputText = text;
      hasOutput = Boolean(text);
      output.innerHTML = text && !folded ? highlightJson(text) : '';
      outputTree.hidden = !text || !folded;
      if (text && folded) outputTree.replaceChildren(renderJsonTree(data));
      else outputTree.replaceChildren();
      output.hidden = !text || folded;
      outputEmpty.hidden = Boolean(text);
      outputMeta.textContent = text ? `${formatBytes(byteLength(text))} · ${text.split('\n').length} 行` : '';
    }

    function apply(transform, successMessage, folded = false) {
      if (!input.value.trim()) {
        toast('请先粘贴 JSON 内容', { tone: 'warning' });
        return;
      }
      const parsed = tryParse();
      if (!parsed.ok) {
        setStatus('error', `JSON 无效 · ${jsonErrorSummary(parsed.error, input.value)}`);
        toast(jsonErrorSummary(parsed.error, input.value), { tone: 'error', duration: 3200 });
        return;
      }
      const indent = Number(indentSelect.value) || 2;
      const text = transform(parsed.data, indent);
      renderOutput(text, { folded, data: parsed.data });
      updateValidation();
      toast(successMessage, { tone: 'success' });
    }

    const formatButton = h(
      'button',
      {
        class: 'btn btn--primary btn--sm',
        type: 'button',
        onclick: () => apply((data, indent) => JSON.stringify(data, null, indent), '已格式化', true)
      },
      icon('sparkles', 14),
      h('span', { text: '格式化' })
    );

    const minifyButton = h(
      'button',
      {
        class: 'btn btn--sm',
        type: 'button',
        onclick: () => apply((data) => JSON.stringify(data), '已压缩')
      },
      icon('code', 14),
      h('span', { text: '压缩' })
    );

    const toolbar = h(
      'div',
      { class: 'json-toolbar card' },
      formatButton,
      minifyButton,
      h('span', { class: 'json-toolbar__divider' }),
      h('span', { class: 'json-toolbar__label', text: '缩进' }),
      indentSelect,
      h('span', { class: 'json-toolbar__spacer' }),
      status
    );

    const inputPanel = h(
      'section',
      { class: 'panel json-panel' },
      h(
        'header',
        { class: 'panel__head' },
        h('span', { class: 'panel__title', text: '输入' }),
        h('span', { class: 'panel__spacer' }),
        h('button', {
          class: 'btn btn--sm btn--ghost',
          type: 'button',
          onclick: () => {
            input.value = JSON.stringify(SAMPLE, null, 2);
            updateValidation();
            renderOutput('');
            input.focus();
          },
          text: '示例'
        }),
        h('button', {
          class: 'btn btn--sm btn--ghost',
          type: 'button',
          onclick: () => {
            input.value = '';
            renderOutput('');
            setStatus('idle', '等待输入');
            input.focus();
          },
          text: '清空'
        })
      ),
      h('div', { class: 'panel__body' }, input)
    );

    const outputPanel = h(
      'section',
      { class: 'panel json-panel' },
      h(
        'header',
        { class: 'panel__head' },
        h('span', { class: 'panel__title', text: '输出' }),
        outputMeta,
        h('span', { class: 'panel__spacer' }),
        h(
          'button',
          {
            class: 'btn btn--sm btn--ghost',
            type: 'button',
            onclick: () => copyText(outputText, '结果已复制'),
            text: '复制'
          },
          icon('copy', 13)
        ),
        h('button', {
          class: 'btn btn--sm btn--ghost',
          type: 'button',
          onclick: async () => {
            if (!outputText) return toast('还没有可保存的结果', { tone: 'warning' });
            try {
              const result = await window.toolbox.file.saveText({
                title: '保存 JSON',
                defaultName: `formatted-${Date.now()}.json`,
                content: outputText
              });
              if (result.saved) toast('已保存', { tone: 'success' });
            } catch (error) {
              toast('保存失败：' + error.message, { tone: 'error' });
            }
          },
          text: '保存'
        })
      ),
      h('div', { class: 'panel__body' }, output, outputTree, outputEmpty)
    );

    const page = h(
      'div',
      { class: 'page page--wide json-page' },
      h(
        'header',
        { class: 'page-head' },
        h(
          'div',
          { class: 'page-head__main' },
          h('span', { class: 'page-head__icon page-head__icon--blue' }, icon('braces', 20)),
          h('div', {}, h('h1', { text: 'JSON 工具' }), h('p', { text: '格式化、压缩、校验 JSON；输出结果可复制或另存为文件。' }))
        ),
        h('span', { class: 'badge badge--outline', text: '本地处理' })
      ),
      toolbar,
      h('div', { class: 'json-split' }, inputPanel, outputPanel)
    );

    container.appendChild(page);

    input.addEventListener('input', () => {
      updateValidationSoon();
      if (hasOutput) {
        renderOutput('');
      }
    });
    input.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        formatButton.click();
      }
    });
    indentSelect.addEventListener('change', () => {
      if (hasOutput) formatButton.click();
    });

    renderOutput('');
    updateValidation();
    setTimeout(() => input.focus(), 80);

    return () => {
      updateValidationSoon.cancel();
    };
  }
};
