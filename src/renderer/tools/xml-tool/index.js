import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { copyText } from '../../core/clipboard.js';
import { createTextSearch } from '../../core/text-search.js';
import { byteLength, formatBytes } from '../../core/format.js';
import { variableReference } from '../../../shared/environment.js';

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<order id="A-1001">
  <customer>示例客户</customer>
  <items>
    <item sku="P-01" quantity="2">示例商品</item>
  </items>
</order>`;

// Drafts stay in renderer memory and reset when the client process restarts.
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

function xmlError(documentNode, source) {
  const root = documentNode.documentElement;
  const parserErrors = [
    ...Array.from(documentNode.getElementsByTagName('parsererror')),
    ...Array.from(documentNode.getElementsByTagNameNS('*', 'parsererror'))
  ];
  const looksLikeParserError = (node) => /error on line|xml parsing error|not well-formed|mismatch|undefined entity/i.test(node.textContent || '');
  const parserError = parserErrors.find((node) => /parsererror/i.test(node.namespaceURI || '') || looksLikeParserError(node))
    || (root?.localName === 'parsererror' && looksLikeParserError(root) ? root : null);
  if (!parserError) return null;

  const detail = parserError.textContent.replace(/\s+/g, ' ').trim();
  const location = detail.match(/line\s+(\d+)\s+at\s+column\s+(\d+)/i)
    || detail.match(/line\s+(\d+)[, ]+column\s+(\d+)/i);
  const line = location ? Number(location[1]) : null;
  const column = location ? Number(location[2]) : null;
  let offset = 0;
  if (line && column) {
    const lines = source.split('\n');
    offset = lines.slice(0, line - 1).reduce((sum, current) => sum + current.length + 1, 0) + Math.max(0, column - 1);
    offset = Math.min(source.length, offset);
  }
  const locationText = line && column ? `第 ${line} 行，第 ${column} 列：` : '';
  const conciseDetail = detail
    .replace(/^This page contains the following errors:\s*/i, '')
    .replace(/Below is a rendering of the page up to the first error\.?/i, '')
    .trim();
  return { error: `${locationText}${conciseDetail || 'XML 结构不完整或格式有误'}`, offset };
}

function formatXml(source) {
  const documentNode = new DOMParser().parseFromString(source, 'application/xml');
  const error = xmlError(documentNode, source);
  if (error) return { ok: false, ...error };

  const root = documentNode.documentElement;
  if (!root) return { ok: false, error: 'XML 文档缺少根节点', offset: 0 };

  const isIndentWhitespace = (node) => node.nodeType === Node.TEXT_NODE
    && !node.nodeValue.trim()
    && /[\r\n]/.test(node.nodeValue);

  const normalizeElement = (element, depth) => {
    const children = Array.from(element.childNodes);
    const hasElements = children.some((child) => child.nodeType === Node.ELEMENT_NODE);
    const hasMixedText = children.some((child) =>
      (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE)
      && (!child.nodeValue.trim() ? !isIndentWhitespace(child) : true)
    );

    // Leave mixed content untouched so indentation never changes its text value.
    if (!hasElements || hasMixedText) return;

    for (const child of children) {
      if (isIndentWhitespace(child)) element.removeChild(child);
    }
    const content = Array.from(element.childNodes);
    for (const child of content) {
      if (child.nodeType === Node.ELEMENT_NODE) normalizeElement(child, depth + 1);
      element.insertBefore(documentNode.createTextNode(`\n${'  '.repeat(depth + 1)}`), child);
    }
    element.appendChild(documentNode.createTextNode(`\n${'  '.repeat(depth)}`));
  };

  normalizeElement(root, 0);
  const serializer = new XMLSerializer();
  const topLevelNodes = Array.from(documentNode.childNodes).filter((node) => !isIndentWhitespace(node));
  const body = topLevelNodes.map((node) => serializer.serializeToString(node)).join('\n').trim();
  const declaration = source.match(/^\s*(<\?xml\s+[^?]*\?>)/i)?.[1];
  const formatted = declaration && !body.startsWith(declaration) ? `${declaration}\n${body}` : body;
  return { ok: true, text: formatted };
}

export default {
  id: 'xml-tool',
  title: 'XML格式化',
  group: '文本工具',
  icon: 'code',
  order: 31,
  description: 'XML格式化',
  keywords: ['xml', '格式化', '校验', '文本'],
  fixedViewport: false,

  keepAlive: true,

  mount(container) {
    const input = h('textarea', {
      class: 'json-editor',
      spellcheck: 'false',
      placeholder: '在这里输入或粘贴 XML…\n\n右侧会即时显示格式化结果。'
    });
    const output = h('pre', { class: 'code json-output xml-output' });
    const outputMeta = h('span', { class: 'panel__meta' });
    const outputEmpty = h(
      'div',
      { class: 'empty json-output-empty' },
      h('span', { class: 'empty__icon' }, icon('code', 20)),
      h('strong', { text: '等待格式化' }),
      h('span', { text: '输入有效 XML 后，格式化结果会自动显示在这里。' })
    );
    const page = h('div', { class: 'page page--wide json-page xml-page' });
    const reportTabs = h('div', { class: 'json-reports', role: 'tablist', 'aria-label': '报文列表' });
    const warningHost = h('div', { class: 'json-validation-warning', hidden: true });
    const inputPanel = h('section', { class: 'panel json-panel json-panel--input' });
    const outputPanel = h('section', { class: 'panel json-panel json-panel--output' });
    const split = h('div', { class: 'json-split' }, inputPanel, outputPanel);
    let reports = sessionState.reports;
    let nextReportId = sessionState.nextReportId;
    let activeReportId = sessionState.activeReportId;
    let outputText = '';

    function activeReport() {
      return reports.find((report) => report.id === activeReportId) || reports[0];
    }

    function persistSession() {
      sessionState.reports = reports;
      sessionState.nextReportId = nextReportId;
      sessionState.activeReportId = activeReportId;
    }

    function renderOutput(text) {
      outputText = text;
      output.textContent = text;
      output.hidden = !text;
      outputEmpty.hidden = Boolean(text);
      outputMeta.textContent = text ? `${formatBytes(byteLength(text))} · ${text.split('\n').length} 行` : '';
    }

    function hideWarning() {
      warningHost.hidden = true;
      warningHost.replaceChildren();
    }

    function showWarning(report, message, offset, value) {
      const maxErrorLength = 160;
      const shortMessage = message.length > maxErrorLength ? `${message.slice(0, maxErrorLength).trimEnd()}…` : message;
      const dismiss = () => {
        hideWarning();
        if (activeReportId !== report.id || input.value !== value) return;
        input.focus();
        input.setSelectionRange(offset, offset);
      };
      warningHost.hidden = false;
      warningHost.replaceChildren(h(
        'div',
        { class: 'modal-card modal-card--warning json-validation-card', role: 'alertdialog', 'aria-modal': 'false', 'aria-label': 'XML 格式错误' },
        h('div', { class: 'modal-card__head' },
          h('span', { class: 'modal-card__warning-icon' }, icon('alert', 18)),
          h('h2', { text: 'XML 格式错误' }),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: dismiss }, icon('close', 16))
        ),
        h('p', { class: 'modal-card__desc', text: `${shortMessage}。请检查报文内容后再继续。`, title: `${message}。请检查报文内容后再继续。` }),
        h('div', { class: 'modal-card__actions' }, h('button', { class: 'btn btn--primary', type: 'button', onclick: dismiss, text: '知道了' }))
      ));
    }

    async function updateFromInput() {
      const report = activeReport();
      report.value = input.value;
      persistSession();
      if (!input.value.trim()) {
        hideWarning();
        renderOutput('');
        return;
      }
      const original = input.value;
      let value = original;
      if (variableReference(original)) {
        try { value = await window.toolbox.environment.resolvePublic(original); }
        catch (error) {
          if (activeReportId === report.id && input.value === original) {
            renderOutput(''); showWarning(report, error.message, 0, original);
          }
          return;
        }
        if (activeReportId !== report.id || input.value !== original) return;
      }
      const result = formatXml(value);
      if (!result.ok) {
        renderOutput('');
        showWarning(report, result.error, value === original ? result.offset : 0, original);
        return;
      }
      hideWarning();
      renderOutput(result.text);
    }

    function renderTabs() {
      reportTabs.replaceChildren(
        ...reports.map((report) => {
          const tab = h('button', {
            class: `json-report-tab${report.id === activeReportId ? ' is-active' : ''}`,
            type: 'button', role: 'tab', 'aria-selected': String(report.id === activeReportId),
            title: report.name, onclick: () => selectReport(report.id)
          }, h('span', { text: report.name }));
          const controls = [tab];
          if (report.id !== 1) controls.push(h('button', {
            class: 'json-report-remove', type: 'button', 'aria-label': `删除${report.name}`, title: `删除${report.name}`,
            text: '×', onclick: () => removeReport(report.id)
          }));
          return h('div', { class: 'json-report-group' }, ...controls);
        }),
        h('button', { class: 'btn btn--sm btn--ghost json-report-add', type: 'button', onclick: addReport, 'aria-label': '新增报文', title: '新增报文' },
          icon('plus', 14), h('span', { text: '新增' }))
      );
    }

    function setOutputExpanded(expanded) {
      page.classList.toggle('is-output-expanded', expanded);
      expandOutputButton.hidden = expanded;
      collapseOutputButton.hidden = !expanded;
      (expanded ? collapseOutputButton : expandOutputButton).focus();
    }

    function selectReport(id) {
      if (id === activeReportId) return;
      activeReportId = id;
      persistSession();
      input.value = activeReport().value;
      setOutputExpanded(false);
      renderTabs();
      updateFromInput();
      input.focus();
    }

    function removeReport(id) {
      if (id === 1) return;
      const index = reports.findIndex((report) => report.id === id);
      if (index < 0) return;
      reports = reports.filter((report) => report.id !== id);
      reports.forEach((report, reportIndex) => { report.name = `报文 ${reportIndex + 1}`; });
      if (activeReportId === id) {
        activeReportId = reports[Math.max(0, index - 1)]?.id ?? reports[0].id;
        input.value = activeReport().value;
        setOutputExpanded(false);
        updateFromInput();
      }
      persistSession();
      renderTabs();
      toast('报文已删除', { tone: 'success' });
    }

    function addReport() {
      const report = { id: nextReportId++, name: `报文 ${reports.length + 1}`, value: '' };
      reports.push(report);
      activeReportId = report.id;
      persistSession();
      input.value = '';
      setOutputExpanded(false);
      renderTabs();
      updateFromInput();
      input.focus();
    }

    inputPanel.append(
      h('header', { class: 'panel__head' },
        h('span', { class: 'panel__title', text: '输入' }),
        h('span', { class: 'panel__spacer' }),
        h('button', { class: 'icon-btn json-panel-action', type: 'button', 'aria-label': '填入示例', title: '填入示例', onclick: () => { input.value = SAMPLE; updateFromInput(); input.focus(); } }, icon('sample', 15)),
        h('button', { class: 'icon-btn json-panel-action', type: 'button', 'aria-label': '清空输入', title: '清空输入', onclick: () => { input.value = ''; updateFromInput(); input.focus(); } }, icon('trash', 15))
      ),
      h('div', { class: 'panel__body' }, input)
    );

    const expandOutputButton = h('button', { class: 'icon-btn json-output-expand', type: 'button', 'aria-label': '展开输出', title: '展开输出', onclick: () => setOutputExpanded(true) }, icon('expand', 15));
    const collapseOutputButton = h('button', { class: 'icon-btn json-panel-action json-output-collapse', type: 'button', 'aria-label': '返回并排视图', title: '返回并排视图', onclick: () => setOutputExpanded(false) }, icon('collapse', 15));
    outputPanel.append(
      h('header', { class: 'panel__head json-output-head' },
        h('span', { class: 'panel__title', text: '输出' }), outputMeta, h('span', { class: 'panel__spacer' }),
        h('button', { class: 'icon-btn json-panel-action', type: 'button', 'aria-label': '复制输出', title: '复制输出', onclick: () => copyText(outputText, '结果已复制') }, icon('copy', 15)),
        h('button', { class: 'icon-btn json-panel-action', type: 'button', 'aria-label': '保存输出', title: '保存输出', onclick: async () => {
          if (!outputText) return toast('还没有可保存的结果', { tone: 'warning' });
          try {
            const result = await window.toolbox.file.saveText({ title: '保存 XML', defaultName: `formatted-${Date.now()}.xml`, content: outputText });
            if (result.saved) toast('已保存', { tone: 'success' });
          } catch (error) {
            toast(`保存失败：${error.message}`, { tone: 'error' });
          }
        } }, icon('save', 15)),
        expandOutputButton,
        collapseOutputButton
      ),
      h('div', { class: 'panel__body' }, output, outputEmpty)
    );

    page.append(
      h('header', { class: 'page-head' },
        h('div', { class: 'page-head__main' },
          h('span', { class: 'page-head__icon page-head__icon--blue' }, icon('code', 20)),
          h('div', {}, h('h1', { text: 'XML格式化' }), h('p', { text: '输入 XML，右侧即时显示格式化结果。' }))
        )
      ),
      reportTabs,
      warningHost,
      split
    );
    container.appendChild(page);
    const search = createTextSearch(page, { getTargets: () => [input, output] });
    input.addEventListener('input', updateFromInput);
    input.value = activeReport().value;
    renderTabs();
    updateFromInput();
    input.setSelectionRange(Math.min(sessionState.selectionStart, input.value.length), Math.min(sessionState.selectionEnd, input.value.length));
    input.scrollTop = sessionState.inputScrollTop;
    input.scrollLeft = sessionState.inputScrollLeft;

    const dispose = () => {
      search.destroy();
      persistSession();
      sessionState.inputScrollTop = input.scrollTop;
      sessionState.inputScrollLeft = input.scrollLeft;
      sessionState.selectionStart = input.selectionStart;
      sessionState.selectionEnd = input.selectionEnd;
      sessionState.outputScrollTop = output.scrollTop;
      sessionState.outputScrollLeft = output.scrollLeft;
    };
    dispose.deactivate = () => search.deactivate();
    dispose.activate = () => { search.activate(); if (variableReference(input.value)) void updateFromInput(); };
    return dispose;
  }
};
