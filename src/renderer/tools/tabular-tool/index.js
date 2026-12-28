import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { confirmDialog } from '../../core/modal.js';
import { parseCsv, compareTables } from '../../../shared/tabular/csv.js';

const api = () => window.toolbox.tabular;
const button = (label, fn, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick: fn }, label);
const fail = error => {
  console.error('[tabular]', error);
  toast(error?.message || String(error), { tone: 'error' });
};
const headers = doc => doc.values[doc.headerIndex] || [];
const width = doc => doc.values.reduce((n, row) => Math.max(n, row.length), 0);

function dropTarget(node, kind, accept) {
  node.addEventListener('dragover', e => { e.preventDefault(); node.classList.add('is-dragging'); });
  node.addEventListener('dragleave', e => { if (!node.contains(e.relatedTarget)) node.classList.remove('is-dragging'); });
  node.addEventListener('drop', e => {
    e.preventDefault(); node.classList.remove('is-dragging');
    const file = e.dataTransfer.files[0];
    if (file) { try { void accept(window.toolbox.file.pathForFile(file)); } catch (error) { fail(error); } }
  });
}

function importZone({ label, name, kind, open, onRemove }) {
  const actions = h('div', { class: 'tabular-drop__actions' },
    button(name ? '更换文件' : '选择文件', () => void open(), 'btn--primary'));
  if (name) {
    actions.appendChild(h('button', { type: 'button', class: 'tabular-drop__remove',
      'aria-label': `移除${label}`, title: `移除${label}`,
      onclick: event => { event.stopPropagation(); void onRemove?.(); } }, icon('trash', 16)));
  }
  const zone = h('section', { class: 'tabular-drop', 'aria-label': label },
    h('div', { class: 'tabular-drop__heading' },
      h('span', { class: 'tabular-drop__icon' }, icon('folder', 19)),
      h('div', { class: 'tabular-drop__details' },
        h('strong', { text: label }),
        h('div', { class: 'tabular-drop__name', 'data-file-name': '', title: name || '',
          text: name || '拖放文件到这里' }),
        h('span', { class: 'tabular-drop__format', text: `支持 .${kind} 文件` }))),
      actions);
  dropTarget(zone, kind, open);
  return zone;
}

function importPanel(title, zones, single = false) {
  return h('section', { class: 'tabular-import' + (single ? ' tabular-import--single' : ''), 'aria-label': title },
    !single && h('div', { class: 'tabular-import__header' },
      h('strong', { text: title }),
      h('span', { text: '支持拖放' })),
    h('div', { class: 'tabular-inputs' }, zones));
}

function showCellValue(side, field, row, value) {
  const dialog = h('dialog', { class: 'tabular-value-dialog', 'aria-label': `${side} · ${field} · 第 ${row} 行` },
    h('div', { class: 'tabular-value-dialog__head' },
      h('div', {}, h('strong', { text: field }), h('span', { text: `${side} · 第 ${row} 行` })),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': '关闭', onclick: () => dialog.close() }, icon('close', 16))),
    h('pre', { class: 'tabular-value-dialog__content', text: value === '' ? '（空值）' : value }),
    h('div', { class: 'tabular-value-dialog__actions' },
      button('关闭', () => dialog.close(), 'btn--primary')));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

function grid({ doc, rows, columnCount, differences, editable, onEdit, cellTitle, onCellOpen }) {
  const count = columnCount ?? width(doc), names = headers(doc), height = 30;
  const body = h('tbody', {});
  const table = h('table', { class: 'tabular-table' },
    h('thead', {}, h('tr', {}, h('th', { text: '#' }),
      Array.from({ length: count }, (_, c) => h('th', { text: names[c] || String(c + 1), title: names[c] || '' })))), body);
  const scroll = h('div', { class: 'tabular-scroll', tabindex: '0', 'aria-label': '数据表格' }, table);
  let start = -1, end = -1, editing = false;
  const spacer = n => h('tr', { class: 'tabular-spacer' }, h('td', { colspan: count + 1, style: { height: n * height + 'px' } }));
  function render(force = false) {
    if (editing) return;
    const first = Math.max(0, Math.floor(scroll.scrollTop / height) - 8);
    const last = Math.min(rows.length, first + Math.ceil((scroll.clientHeight || 480) / height) + 20);
    if (!force && first === start && last === end) return;
    start = first; end = last;
    const nodes = [spacer(first)];
    for (let i = first; i < last; i++) {
      const entry = rows[i], cells = entry?.row || [];
      const tr = h('tr', {}, h('th', { text: entry ? String(entry.index + 1) : '—' }));
      for (let c = 0; c < count; c++) {
        const value = cells[c] ?? '';
        const td = h('td', { class: differences?.(i, c) ? 'is-different' : '', text: value, title: cellTitle?.(i, c, value) ?? value });
        if (onCellOpen && entry) {
          td.classList.add('is-inspectable');
          td.title = `${value || '（空值）'}\n双击查看完整内容`;
          td.addEventListener('dblclick', () => onCellOpen({ entry, column: c, value }));
        }
        if (editable && entry && c < cells.length) {
          td.classList.add('is-editable');
          td.addEventListener('dblclick', () => {
            if (editing) return;
            editing = true;
            const input = h('textarea', { class: 'tabular-cell-input', value, 'aria-label': '编辑单元格' });
            td.replaceChildren(input); input.focus(); input.select();
            let finished = false;
            function finish(save) {
              if (finished) return;
              finished = true; editing = false;
              if (save && input.value !== value) onEdit(entry.index + doc.dataStart, c, input.value);
              render(true);
            }
            input.addEventListener('blur', () => finish(true));
            input.addEventListener('keydown', e => {
              if (e.key === 'Escape') { e.preventDefault(); finish(false); }
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
            });
          });
        }
        tr.appendChild(td);
      }
      nodes.push(tr);
    }
    nodes.push(spacer(rows.length - last)); body.replaceChildren(...nodes);
  }
  scroll.addEventListener('scroll', () => render());
  render(true);
  return { node: scroll, refresh: () => render(true) };
}

function rowEntries(doc) {
  return doc.values.slice(doc.dataStart).map((row, index) => ({ row, index }));
}
function head(title, description) {
  return h('header', { class: 'page-head' }, h('div', { class: 'page-head__main' },
    h('span', { class: 'page-head__icon page-head__icon--blue' }, icon('table', 20)),
    h('div', {}, h('h1', { text: title }), h('p', { text: description }))));
}

function compareMount(container, kind) {
  const state = { left: null, right: null, selected: '', keys: [] };
  const root = h('div', { class: 'page page--wide tabular-page' }, head(kind === 'res' ? 'RES对比' : 'CSV对比',
    kind === 'res' ? '导入两个 RES，选择同名表查看差异。' : '导入两个 CSV，自动显示单元格差异。'));
  const inputs = h('div', {}), content = h('div', {});
  root.append(inputs, content); container.append(root);
  async function open(side, path) {
    try {
      const file = await api().open(kind, path);
      if (!file) return;
      try { file.tables.forEach(t => { t.doc = parseCsv(t.text); }); }
      catch (error) { await api().release(file.token); throw error; }
      if (state[side]) void api().release(state[side].token);
      state[side] = file; state.keys = []; state.selected = ''; render();
    } catch (error) { fail(error); }
  }
  function render() {
    inputs.replaceChildren(importPanel('导入对比文件', ['left', 'right'].map(side =>
      importZone({ label: side === 'left' ? '左侧文件' : '右侧文件', name: state[side]?.name,
        kind, open: path => open(side, path), onRemove: () => {
          if (state[side]) void api().release(state[side].token);
          state[side] = null; state.selected = ''; state.keys = []; render();
        } }))));
    content.replaceChildren();
    if (!state.left || !state.right) {
      const loaded = Number(Boolean(state.left)) + Number(Boolean(state.right));
      content.append(h('div', { class: 'tabular-compare-empty', role: 'status' },
        icon('diff', 18), h('div', {}, h('strong', { text: '对比结果' }),
          h('p', { text: loaded ? '再导入另一侧文件即可开始对比。' : '导入左右文件后，差异会显示在这里。' })),
        h('span', { class: 'tabular-compare-empty__count', text: `${loaded} / 2` })));
      return;
    }
    let left, right;
    if (kind === 'res') {
      const a = state.left.tables, b = state.right.tables;
      const names = [...new Set([...a.map(t => t.name), ...b.map(t => t.name)])].sort((x,y) => x.localeCompare(y, 'zh-CN', { numeric: true }));
      const common = names.filter(n => a.some(t => t.name === n) && b.some(t => t.name === n));
      if (!names.includes(state.selected)) state.selected = common[0] || names[0] || '';
      content.append(h('div', { class: 'tabular-tables' }, names.map(n => {
        const both = common.includes(n);
        const onlySide = both ? '' : a.some(t => t.name === n) ? ' tabular-tag--left-only' : ' tabular-tag--right-only';
        return h('button', { type: 'button', class: 'tabular-tag' + onlySide + (n === state.selected ? ' is-active' : ''),
          title: both ? n : `${n}（仅${a.some(t => t.name === n) ? '左侧' : '右侧'}）`,
          onclick: () => { state.selected = n; state.keys = []; render(); } },
          n + (both ? '' : a.some(t => t.name === n) ? ' · 仅左侧' : ' · 仅右侧'));
      })));
      left = a.find(t => t.name === state.selected)?.doc; right = b.find(t => t.name === state.selected)?.doc;
    } else { left = state.left.tables[0].doc; right = state.right.tables[0].doc; }
    if (!left || !right) {
      const available = left || right;
      const availableSide = left ? '左侧' : '右侧';
      const only = grid({ doc: available, rows: rowEntries(available), onCellOpen: ({ entry, column, value }) =>
        showCellValue(availableSide, headers(available)[column] || `字段 ${column + 1}`, entry.index + 1, value) });
      const panel = (side, contentNode) => h('section', { class: 'tabular-panel' },
        h('strong', { text: side }), contentNode);
      content.append(h('p', { class: 'tabular-summary', text: `“${state.selected}”仅存在于${availableSide}` }),
        panel('左侧', left ? only.node : h('div', { class: 'tabular-missing', role: 'status', text: `此文件中没有“${state.selected}”` })),
        panel('右侧', right ? only.node : h('div', { class: 'tabular-missing', role: 'status', text: `此文件中没有“${state.selected}”` })));
      return;
    }
    const select = h('select', { multiple: true, size: Math.min(4, Math.max(2, headers(left).length)),
      'aria-label': '匹配列，留空按行号匹配', onchange: e => {
        state.keys = Array.from(e.target.selectedOptions, o => Number(o.value)); render();
      } }, headers(left).map((name, i) => h('option', { value: i, selected: state.keys.includes(i), text: name || String(i + 1) })));
    const controls = h('div', { class: 'tabular-controls' }, h('span', { text: '匹配列（不选按行号，Ctrl 可多选）' }),
      select, button('按行号匹配', () => { state.keys = []; render(); }));
    content.append(controls);
    let pairs;
    try { pairs = compareTables(left, right, state.keys); }
    catch (error) { content.append(h('p', { class: 'tabular-warning', text: error.message })); return; }
    const nameDiff = kind === 'csv' && state.left.name !== state.right.name;
    const different = (i,c) => nameDiff || Boolean(pairs[i].different[c]) || headers(left)[c] !== headers(right)[c];
    const columnCount = Math.max(width(left), width(right));
    const inspect = side => ({ entry, column, value }) =>
      showCellValue(side, headers(side === '左侧' ? left : right)[column] || `字段 ${column + 1}`, entry.index + 1, value);
    const a = grid({ doc: left, rows: pairs.map(p => p.left), columnCount, differences: different, onCellOpen: inspect('左侧') });
    const b = grid({ doc: right, rows: pairs.map(p => p.right), columnCount, differences: different, onCellOpen: inspect('右侧') });
    let syncing = false;
    const sync = (from, to) => from.addEventListener('scroll', () => {
      if (syncing) return;
      syncing = true; to.scrollTop = from.scrollTop; to.scrollLeft = from.scrollLeft; syncing = false;
    });
    sync(a.node, b.node); sync(b.node, a.node);
    content.append(h('p', { class: 'tabular-summary', text: `共 ${pairs.length} 行，${pairs.filter((p,i) => p.different.some(Boolean) || nameDiff).length} 行有差异${nameDiff ? ' · 文件名不同' : ''}` }),
      h('section', { class: 'tabular-panel' }, h('strong', { text: '左侧' }), a.node),
      h('section', { class: 'tabular-panel' }, h('strong', { text: '右侧' }), b.node));
  }
  render();
  return () => { for (const side of ['left','right']) if (state[side]) void api().release(state[side].token); root.remove(); };
}

function editMount(container) {
  let file = null, docs = new Map(), changes = new Map(), undo = [], redo = [], selected = '', activeGrid = null;
  const root = h('div', { class: 'page page--wide tabular-page' }, head('RES修改', '编辑 RES 内的 CSV 单元格，校验后重新打包。'));
  const host = h('div', {}); root.append(host); container.append(root);
  function key(table, row, column) { return JSON.stringify([table, row, column]); }
  function apply(edit, value) {
    const k = key(edit.table, edit.row, edit.column), doc = docs.get(edit.table);
    if (value === doc.values[edit.row][edit.column]) changes.delete(k);
    else changes.set(k, { table: edit.table, row: edit.row, column: edit.column, value });
  }
  function effective(table) {
    const doc = docs.get(table), values = doc.values.map(r => [...r]);
    for (const edit of changes.values()) if (edit.table === table) values[edit.row][edit.column] = edit.value;
    return { ...doc, values };
  }
  async function open(path) {
    try {
      if (changes.size && !await confirmDialog({ title: '替换当前 RES？', description: '未打包的修改将丢失。', confirmText: '继续', cancelText: '取消' })) return;
      const next = await api().open('res', path);
      if (!next) return;
      let parsed;
      try { parsed = new Map(next.tables.map(t => [t.name, parseCsv(t.text)])); }
      catch (error) { await api().release(next.token); throw error; }
      if (file) void api().release(file.token);
      file = next; docs = parsed; changes = new Map(); undo = []; redo = []; selected = next.tables[0]?.name; render();
    } catch (error) { fail(error); }
  }
  async function save(mode) {
    try {
      const result = await api().saveRes(file.token, [...changes.values()], mode);
      if (!result) return;
      if (result.tables) {
        docs = new Map(result.tables.map(t => [t.name, parseCsv(t.text)]));
        changes.clear(); undo = []; redo = [];
      }
      toast('RES 已保存' + (result.backup ? '，原包已备份' : ''), { tone: 'success' }); render();
    } catch (error) { fail(error); }
  }
  function render() {
    host.replaceChildren();
    const workspace = h('section', { class: 'tabular-edit-workspace' });
    host.append(workspace);
    workspace.append(importPanel('导入 RES', [
      importZone({ label: '待修改文件', name: file?.name, kind: 'res', open, onRemove: async () => {
        if (changes.size && !await confirmDialog({ title: '移除当前 RES？',
          description: '未打包的单元格修改将被清除。', confirmText: '移除文件', cancelText: '继续编辑', danger: true })) return;
        if (file) void api().release(file.token);
        file = null; docs = new Map(); changes = new Map(); undo = []; redo = []; selected = ''; render();
      } })
    ], true));
    if (!file) {
      workspace.append(h('div', { class: 'tabular-edit-empty' },
        h('span', { class: 'tabular-edit-empty__icon' }, icon('table', 22)),
        h('div', {}, h('strong', { text: 'CSV 表格' }),
          h('p', { text: '导入 RES 后，在这里选择并编辑 CSV。' }))));
      return;
    }
    workspace.append(h('div', { class: 'tabular-tables' }, [...docs.keys()].map(n =>
      h('button', { type: 'button', class: 'tabular-tag' + (n === selected ? ' is-active' : ''),
        onclick: () => { selected = n; render(); } }, n + ([...changes.values()].some(e => e.table === n) ? ' •' : '')))));
    const controls = h('div', { class: 'tabular-controls' },
      button('撤销', () => { const e = undo.pop(); if (e) { apply(e, e.before); redo.push(e); selected = e.table; render(); } }),
      button('重做', () => { const e = redo.pop(); if (e) { apply(e, e.after); undo.push(e); selected = e.table; render(); } }),
      h('span', { 'data-edit-status': '', text: `已修改 ${changes.size} 个单元格 · 双击单元格编辑` }),
      button('覆盖原包', () => void save('overwrite')), button('生成新 RES', () => void save('new'), 'btn--primary'));
    workspace.append(controls);
    const doc = effective(selected);
    activeGrid = grid({ doc, rows: rowEntries(doc), editable: true, differences: (i,c) => changes.has(key(selected, i + doc.dataStart, c)),
      cellTitle: (i, c, value) => {
        const original = docs.get(selected).values[i + doc.dataStart]?.[c];
        return original !== undefined && original !== value ? `原值：${original}\n当前值：${value}` : value;
      },
      onEdit: (row, column, value) => {
        const edit = { table: selected, row, column, before: doc.values[row][column], after: value };
        apply(edit, value); undo.push(edit); redo = [];
        doc.values[row][column] = value;
        const status = controls.querySelector('[data-edit-status]');
        if (status) status.textContent = `已修改 ${changes.size} 个单元格 · 双击单元格编辑`;
        const tag = workspace.querySelector('.tabular-tag.is-active');
        if (tag) tag.textContent = selected + ([...changes.values()].some(e => e.table === selected) ? ' •' : '');
      } });
    workspace.append(h('section', { class: 'tabular-panel' }, activeGrid.node));
  }
  render();
  return () => { if (file) void api().release(file.token); root.remove(); };
}

export const csvCompare = { id: 'csv-compare', title: 'CSV对比', group: '文本工具', icon: 'table-compare', order: 33,
  keywords: ['csv', '对比'], description: '对比 CSV 表格', keepAlive: true, mount: container => compareMount(container, 'csv') };
export const resCompare = { id: 'res-compare', title: 'RES对比', group: 'RES工具', icon: 'archive-compare', order: 1,
  keywords: ['res', '对比'], description: '对比 RES 中的同名 CSV', keepAlive: true, mount: container => compareMount(container, 'res') };
export const resEdit = { id: 'res-edit', title: 'RES修改', group: 'RES工具', icon: 'folder', order: 2,
  keywords: ['res', '修改', '打包'], description: '编辑并重新打包 RES', keepAlive: true, mount: editMount };
