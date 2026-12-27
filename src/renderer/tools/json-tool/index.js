import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { copyText } from '../../core/clipboard.js';
import { byteLength, formatBytes } from '../../core/format.js';
import { jsonErrorSummary } from '../../core/json.js';
import { renderJsonTree } from '../../core/json-tree.js';

const SAMPLE = {
  name: '个人工具箱',
  version: '1.0.0',
  local: true,
  tools: ['京东 SP-API 平台', 'JSON 工具'],
  features: { signing: 'MD5', storage: 'DPAPI', theme: ['light', 'dark'] }
};

// Keep JSON drafts in memory while the renderer stays open. A client restart
// reloads this module and intentionally returns the tool to its blank state.
const sessionState = {
  reports: [{ id: 1, name: '报文 1', value: '' }],
  nextReportId: 2,
  activeReportId: 1,
  inputScrollTop: 0,
  inputScrollLeft: 0,
  selectionStart: 0,
  selectionEnd: 0,
  outputScrollTop: 0,
  outputScrollLeft: 0
};

export default {
  id: 'json-tool',
  title: 'JSON格式化',
  group: '文本工具',
  icon: 'braces',
  order: 30,
  shortcut: 3,
  description: 'JSON格式化',
  keywords: ['json', '格式化', '校验', '文本'],
  fixedViewport: false,

  keepAlive: true,

  mount(container) {
    const input = h('textarea', {
      class: 'json-editor',
      spellcheck: 'false',
      placeholder: '在这里输入或粘贴 JSON…\n\n右侧会即时显示格式化结果。'
    });
    const output = h('pre', { class: 'code json-output' });
    const outputTree = h('div', { class: 'json-tree-host json-output-tree', hidden: true });
    const outputMeta = h('span', { class: 'panel__meta' });
    const outputEmpty = h(
      'div',
      { class: 'empty json-output-empty' },
      h('span', { class: 'empty__icon' }, icon('braces', 20)),
      h('strong', { text: '等待格式化' }),
      h('span', { text: '输入 JSON 后，格式化结果会自动显示在这里。' })
    );
    const page = h('div', { class: 'page page--wide json-page' });
    const reportTabs = h('div', { class: 'json-reports', role: 'tablist', 'aria-label': '报文列表' });
    const warningHost = h('div', { class: 'json-validation-warning', hidden: true });
    let contextKey = null;
    const closeKeyMenu = () => {
      contextMenu.hidden = true;
      contextKey = null;
    };
    const copyKeyValue = async () => {
      if (!contextKey) return;
      const value = contextKey.jsonValue;
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      closeKeyMenu();
      await copyText(text, '字段值已复制');
    };
    const copyKeyPath = async () => {
      if (!contextKey) return;
      const path = contextKey.jsonPath;
      closeKeyMenu();
      await copyText(path, '字段路径已复制');
    };
    const contextMenu = h('div', { class: 'input-context-menu json-key-menu', role: 'menu', 'aria-label': '字段操作', hidden: true },
      h('button', { class: 'input-context-menu__item', type: 'button', role: 'menuitem', onclick: copyKeyValue }, '复制值'),
      h('button', { class: 'input-context-menu__item', type: 'button', role: 'menuitem', onclick: copyKeyPath }, '复制路径')
    );
    const inputPanel = h('section', { class: 'panel json-panel json-panel--input' });
    const outputPanel = h('section', { class: 'panel json-panel json-panel--output' });
    const split = h('div', { class: 'json-split' }, inputPanel, outputPanel);
    let outputText = '';
    let nextReportId = sessionState.nextReportId;
    let reports = sessionState.reports;
    let activeReportId = sessionState.activeReportId;

    function activeReport() {
      return reports.find((report) => report.id === activeReportId) || reports[0];
    }

    function persistSession() {
      sessionState.reports = reports;
      sessionState.nextReportId = nextReportId;
      sessionState.activeReportId = activeReportId;
    }

    function renderOutput(text, data = null) {
      outputText = text;
      outputTree.hidden = !text;
      if (text) outputTree.replaceChildren(renderJsonTree(data));
      else outputTree.replaceChildren();
      output.hidden = true;
      outputEmpty.hidden = Boolean(text);
      outputMeta.textContent = text ? `${formatBytes(byteLength(text))} · ${text.split('\n').length} 行` : '';
    }

    function validateHierarchyJson(value) {
      try {
        const data = JSON.parse(value);
        if (!Array.isArray(data) && (data === null || typeof data !== 'object')) {
          return {
            ok: false,
            error: '根节点必须是 JSON 对象或数组；数字、字符串、布尔值和 null 不属于层级数据',
            offset: 0
          };
        }
        return { ok: true, data };
      } catch (error) {
        const position = String(error?.message || '').match(/position\s+(\d+)/i);
        return {
          ok: false,
          error: jsonErrorSummary(error, value),
          offset: Math.min(value.length, position ? Number(position[1]) : 0)
        };
      }
    }

    function hideValidationWarning() {
      warningHost.hidden = true;
      warningHost.replaceChildren();
    }

    function showValidationWarning(report, message, offset, value) {
      const maxErrorLength = 160;
      const shortMessage = message.length > maxErrorLength
        ? `${message.slice(0, maxErrorLength).trimEnd()}…`
        : message;
      const dismiss = () => {
        hideValidationWarning();
        if (activeReportId !== report.id || input.value !== value) return;
        input.focus();
        input.setSelectionRange(offset, offset);
      };
      warningHost.hidden = false;
      warningHost.replaceChildren(h(
        'div',
        { class: 'modal-card modal-card--warning json-validation-card', role: 'alertdialog', 'aria-modal': 'false', 'aria-label': 'JSON 格式错误' },
        h('div', { class: 'modal-card__head' },
          h('span', { class: 'modal-card__warning-icon' }, icon('alert', 18)),
          h('h2', { text: 'JSON 格式错误' }),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: dismiss }, icon('close', 16))
        ),
        h('p', {
          class: 'modal-card__desc',
          text: `${shortMessage}。请检查报文内容后再继续。`,
          title: `${message}。请检查报文内容后再继续。`
        }),
        h('div', { class: 'modal-card__actions' },
          h('button', { class: 'btn btn--primary', type: 'button', onclick: dismiss, text: '知道了' })
        )
      ));
    }

    function updateFromInput() {
      const report = activeReport();
      report.value = input.value;
      persistSession();
      if (!input.value.trim()) {
        hideValidationWarning();
        renderOutput('');
        return;
      }
      const result = validateHierarchyJson(input.value);
      if (!result.ok) {
        renderOutput('');
        showValidationWarning(report, result.error, result.offset, input.value);
        return;
      }
      hideValidationWarning();
      renderOutput(JSON.stringify(result.data, null, 2), result.data);
    }

    function renderReportTabs() {
      reportTabs.replaceChildren(
        ...reports.map((report) => {
          const selected = report.id === activeReportId;
          const tab = h('button', {
            class: `json-report-tab${selected ? ' is-active' : ''}`,
            type: 'button', role: 'tab', 'aria-selected': String(selected),
            title: report.name, onclick: () => { void selectReport(report.id); }
          }, h('span', { text: report.name }));
          const controls = [tab];
          if (report.id !== 1) {
            controls.push(h('button', {
              class: 'json-report-remove', type: 'button',
              'aria-label': `删除${report.name}`, title: `删除${report.name}`,
              text: '×', onclick: () => { void removeReport(report.id); }
            }));
          }
          return h('div', { class: 'json-report-group' }, ...controls);
        }),
        h('button', {
          class: 'btn btn--sm btn--ghost json-report-add',
          type: 'button',
          onclick: () => { void addReport(); },
          'aria-label': '新增报文',
          title: '新增报文'
        }, icon('plus', 14), h('span', { text: '新增' }))
      );
    }

    function selectReport(id) {
      if (id === activeReportId) return;
      activeReportId = id;
      persistSession();
      input.value = activeReport().value;
      setOutputExpanded(false);
      renderReportTabs();
      updateFromInput();
      input.focus();
    }

    function removeReport(id) {
      if (id === 1) return;
      const index = reports.findIndex((report) => report.id === id);
      if (index < 0) return;
      reports = reports.filter((report) => report.id !== id);
      reports.forEach((report, reportIndex) => {
        report.name = `报文 ${reportIndex + 1}`;
      });
      persistSession();
      if (activeReportId === id) {
        activeReportId = reports[Math.max(0, index - 1)]?.id ?? reports[0].id;
        input.value = activeReport().value;
        setOutputExpanded(false);
        updateFromInput();
      }
      renderReportTabs();
      toast('报文已删除', { tone: 'success' });
    }

    function addReport() {
      const reportNumber = reports.length + 1;
      const report = { id: nextReportId++, name: `报文 ${reportNumber}`, value: '' };
      reports.push(report);
      activeReportId = report.id;
      persistSession();
      input.value = '';
      setOutputExpanded(false);
      renderReportTabs();
      updateFromInput();
      input.focus();
    }

    const inputPanelHead = h(
      'header',
      { class: 'panel__head' },
      h('span', { class: 'panel__title', text: '输入' }),
      h('span', { class: 'panel__spacer' }),
      h('button', {
        class: 'icon-btn json-panel-action', type: 'button',
        'aria-label': '填入示例', title: '填入示例',
        onclick: () => {
          input.value = JSON.stringify(SAMPLE, null, 2);
          updateFromInput();
          input.focus();
        }
      }, icon('sample', 15)),
      h('button', {
        class: 'icon-btn json-panel-action', type: 'button',
        'aria-label': '清空输入', title: '清空输入',
        onclick: () => {
          input.value = '';
          updateFromInput();
          input.focus();
        }
      }, icon('trash', 15))
    );
    inputPanel.append(inputPanelHead, h('div', { class: 'panel__body' }, input));

    const expandOutputButton = h('button', {
      class: 'icon-btn json-output-expand',
      type: 'button',
      'aria-label': '展开输出',
      title: '展开输出',
      onclick: () => setOutputExpanded(true)
    }, icon('expand', 15));
    const collapseOutputButton = h('button', {
      class: 'icon-btn json-panel-action json-output-collapse',
      type: 'button',
      'aria-label': '返回并排视图',
      title: '返回并排视图',
      onclick: () => setOutputExpanded(false)
    }, icon('collapse', 15));
    outputPanel.append(
      h('header', { class: 'panel__head json-output-head' },
        h('span', { class: 'panel__title', text: '输出' }), outputMeta, h('span', { class: 'panel__spacer' }),
        h('button', {
          class: 'icon-btn json-panel-action', type: 'button',
          'aria-label': '复制输出', title: '复制输出',
          onclick: () => copyText(outputText, '结果已复制')
        }, icon('copy', 15)),
        h('button', {
          class: 'icon-btn json-panel-action', type: 'button',
          'aria-label': '保存输出', title: '保存输出',
          onclick: async () => {
            if (!outputText) return toast('还没有可保存的结果', { tone: 'warning' });
            try {
              const result = await window.toolbox.file.saveText({
                title: '保存 JSON', defaultName: `formatted-${Date.now()}.json`, content: outputText
              });
              if (result.saved) toast('已保存', { tone: 'success' });
            } catch (error) {
              toast('保存失败：' + error.message, { tone: 'error' });
            }
          }
        }, icon('save', 15)),
        expandOutputButton,
        collapseOutputButton
      ),
      h('div', { class: 'panel__body' }, output, outputTree, outputEmpty)
    );

    function setOutputExpanded(expanded) {
      page.classList.toggle('is-output-expanded', expanded);
      expandOutputButton.hidden = expanded;
      collapseOutputButton.hidden = !expanded;
      if (expanded) collapseOutputButton.focus();
      else expandOutputButton.focus();
    }

    page.append(
      h('header', { class: 'page-head' },
        h('div', { class: 'page-head__main' },
          h('span', { class: 'page-head__icon page-head__icon--blue' }, icon('braces', 20)),
          h('div', {}, h('h1', { text: 'JSON格式化' }), h('p', { text: '输入对象或数组 JSON，右侧即时显示层级格式。' }))
        )
      ),
      reportTabs,
      warningHost,
      split,
      contextMenu
    );
    container.appendChild(page);
    const onTreeContextMenu = (event) => {
      const key = event.target.closest('.json-tree__key');
      if (!key || !outputTree.contains(key)) return;
      event.preventDefault();
      contextKey = key;
      contextMenu.hidden = false;
      const menuRect = contextMenu.getBoundingClientRect();
      contextMenu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - menuRect.width - 8))}px`;
      contextMenu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - menuRect.height - 8))}px`;
    };
    const onDocumentPointerDown = (event) => {
      if (!contextMenu.hidden && !contextMenu.contains(event.target)) closeKeyMenu();
    };
    const onDocumentKeyDown = (event) => {
      if (!page.isConnected) return;
      if (event.key === 'Escape' && !contextMenu.hidden) closeKeyMenu();
    };
    outputTree.addEventListener('contextmenu', onTreeContextMenu);
    document.addEventListener('pointerdown', onDocumentPointerDown);
    document.addEventListener('keydown', onDocumentKeyDown);
    input.addEventListener('input', updateFromInput);
    input.value = activeReport().value;
    renderReportTabs();
    updateFromInput();
    input.setSelectionRange(
      Math.min(sessionState.selectionStart, input.value.length),
      Math.min(sessionState.selectionEnd, input.value.length)
    );
    input.scrollTop = sessionState.inputScrollTop;
    input.scrollLeft = sessionState.inputScrollLeft;
    outputTree.scrollTop = sessionState.outputScrollTop;
    outputTree.scrollLeft = sessionState.outputScrollLeft;

    return () => {
      outputTree.removeEventListener('contextmenu', onTreeContextMenu);
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      document.removeEventListener('keydown', onDocumentKeyDown);
      closeKeyMenu();
      sessionState.reports = reports;
      sessionState.nextReportId = nextReportId;
      sessionState.activeReportId = activeReportId;
      sessionState.inputScrollTop = input.scrollTop;
      sessionState.inputScrollLeft = input.scrollLeft;
      sessionState.selectionStart = input.selectionStart;
      sessionState.selectionEnd = input.selectionEnd;
      sessionState.outputScrollTop = outputTree.scrollTop;
      sessionState.outputScrollLeft = outputTree.scrollLeft;
    };
  }
};
