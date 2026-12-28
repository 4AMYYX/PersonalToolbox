import { h } from '../../core/dom.js';

// CodeMirror owns editing, selection, IME and its virtual viewport. Diff decorations
// are disposable and never inserted into the document text.
export function createInlinePanes({ leftBody, rightBody, gutterBody, inputs, inlineFor, renderGutter, expandFold, onEdit, onUndo, onRedo, onNavigate, onMerge }) {
  const cm = window.CodeMirror;
  const editors = {};
  const decorations = [], folds = [];
  let items = [], rows = [], sync = true, syncing = false, updating = false, active = 'left', frame = 0;
  let limited = false, visibleFrame = 0;
  let lineRows = { left: [], right: [] }, hunkItems = new Map(), viewportKey = '';
  const gutterLayer = h('div', { class: 'diff-inline-gutter' });
  gutterBody.append(gutterLayer);
  let resizeFrame = 0;
  const resizeObserver = new ResizeObserver(() => {
    if (!resizeFrame) resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      for (const editor of Object.values(editors)) {
        if (editor.getWrapperElement().getBoundingClientRect().width) editor.refresh();
      }
      scheduleGutter();
    });
  });
  resizeObserver.observe(leftBody);
  resizeObserver.observe(rightBody);

  for (const side of ['left', 'right']) {
    const body = side === 'left' ? leftBody : rightBody;
    const editor = cm(body, {
      value: inputs[side].value, lineNumbers: true, lineWrapping: false,
      indentWithTabs: false, viewportMargin: 12, inputStyle: 'textarea',
      screenReaderLabel: side === 'left' ? '左侧对比文本' : '右侧对比文本',
      extraKeys: { 'Ctrl-Z': () => onUndo(), 'Cmd-Z': () => onUndo(),
        'Ctrl-Y': () => onRedo(), 'Ctrl-Shift-Z': () => onRedo(), 'Cmd-Shift-Z': () => onRedo(),
        'Alt-Up': () => onNavigate(-1), 'Alt-Down': () => onNavigate(1),
        'Alt-Left': () => onMerge('left'), 'Alt-Right': () => onMerge('right') }
    });
    editors[side] = editor;
    const wrapper = editor.getWrapperElement();
    wrapper.classList.add('diff-inline-editor');
    wrapper.dataset.placeholder = side === 'left' ? '输入或粘贴左侧文本…' : '输入或粘贴右侧文本…';
    wrapper.classList.toggle('is-empty', !editor.getValue());
    editor.getInputField().setAttribute('aria-label', side === 'left' ? '左侧对比文本' : '右侧对比文本');
    editor.on('focus', () => { active = side; });
    editor.on('change', () => {
      wrapper.classList.toggle('is-empty', !editor.getValue());
      if (updating) return;
      clearDecorations();
      items = []; rows = []; gutterLayer.replaceChildren();
      inputs[side].value = editor.getValue();
      onEdit(side);
    });
    editor.on('scroll', () => {
      if (sync && !syncing) {
        syncing = true;
        const other = editors[side === 'left' ? 'right' : 'left'];
        if (other) {
          const position = editor.getScrollInfo();
          const otherPosition = other.getScrollInfo();
          if (Math.abs(otherPosition.left - position.left) > 0.5 || Math.abs(otherPosition.top - position.top) > 0.5) {
            other.scrollTo(position.left, position.top);
          }
        }
        requestAnimationFrame(() => { syncing = false; });
      }
      active = side;
      scheduleGutter();
    });
    editor.on('viewportChange', () => { scheduleGutter(); if (limited) scheduleVisible(); });
  }

  function clearDecorations() {
    for (const clear of decorations.splice(0)) clear();
  }
  function addFold(editor, side, item, collection) {
    const first = lineNumber(rows[item.start], side);
    const last = lineNumber(rows[item.start + item.count - 1], side);
    if (first == null || last == null) return;
    const endLine = last < editor.lineCount() ? last : last - 1;
    const endCh = last < editor.lineCount() ? 0 : editor.getLine(endLine).length;
    const widget = h('span', { class: 'cm-diff-fold', text: '展开相同 ' + item.count + ' 行' });
    widget.addEventListener('click', (event) => { event.preventDefault(); expandFold(item.start); });
    const mark = editor.markText({ line: first - 1, ch: 0 }, { line: endLine, ch: endCh },
      { replacedWith: widget, atomic: true, clearOnEnter: true });
    collection.push(() => mark.clear());
  }
  function markRow(editor, side, line, row) {
    if (!row || row.type === 'equal' || row.type === 'ignored') return;
    const lineClass = 'cm-diff-' + row.type;
    const handle = editor.addLineClass(line, 'background', lineClass);
    decorations.push(() => editor.removeLineClass(handle, 'background', lineClass));
    const segments = inlineFor(row)?.[side];
    if (!segments) return;
    let offset = 0;
    for (const segment of segments) {
      const end = offset + segment.text.length;
      if (segment.type !== 'equal' && end > offset) {
        const mark = editor.markText({ line, ch: offset }, { line, ch: end }, { className: 'cm-diff-inline' });
        decorations.push(() => mark.clear());
      }
      offset = end;
    }
  }
  function scheduleVisible() {
    if (visibleFrame) return;
    visibleFrame = requestAnimationFrame(() => {
      visibleFrame = 0;
      if (!limited) return;
      const views = ['left', 'right'].map(side => editors[side].getViewport());
      const key = views.map(view => view.from + ':' + view.to).join('/');
      if (key === viewportKey) return;
      viewportKey = key;
      clearDecorations();
      ['left', 'right'].forEach((side, index) => {
        for (let line = views[index].from; line < views[index].to; line += 1) {
          markRow(editors[side], side, line, lineRows[side][line]);
        }
      });
    });
  }
  function scheduleGutter() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; renderActions(); });
  }
  function lineNumber(row, side) { return row?.[side === 'left' ? 'leftNo' : 'rightNo']; }
  function positionFor(row, preferred) {
    const number = lineNumber(row, preferred);
    if (number != null) return { side: preferred, line: number - 1 };
    const other = preferred === 'left' ? 'right' : 'left';
    const fallback = lineNumber(row, other);
    return fallback == null ? null : { side: other, line: fallback - 1 };
  }
  function renderActions() {
    if (!items.length) { gutterLayer.replaceChildren(); return; }
    const fragment = document.createDocumentFragment();
    if (limited) {
      const editor = editors[active], view = editor.getViewport(), seen = new Set();
      for (let line = view.from; line < view.to; line += 1) {
        const hunk = lineRows[active][line]?.hunk;
        if (hunk == null || seen.has(hunk) || !hunkItems.has(hunk)) continue;
        seen.add(hunk);
        const top = editor.charCoords({ line, ch: 0 }, 'local').top - editor.getScrollInfo().top;
        if (top < -22 || top > editor.getScrollInfo().clientHeight) continue;
        const index = hunkItems.get(hunk), action = renderGutter(items[index], index);
        action.style.position = 'absolute';
        action.style.top = Math.max(0, top) + 'px';
        action.style.width = '100%';
        fragment.append(action);
      }
      gutterLayer.replaceChildren(fragment);
      return;
    }
    const viewport = editors[active].getScrollInfo().clientHeight;
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (item.kind !== 'row' || item.row.hunk == null) continue;
      if (index > 0 && items[index - 1].kind === 'row' && items[index - 1].row.hunk === item.row.hunk) continue;
      const pos = positionFor(item.row, active);
      if (!pos) continue;
      const editor = editors[pos.side];
      const top = editor.charCoords({ line: pos.line, ch: 0 }, 'local').top - editor.getScrollInfo().top;
      if (top < -22 || top > viewport) continue;
      const action = renderGutter(item, index);
      action.style.position = 'absolute';
      action.style.top = Math.max(0, top) + 'px';
      action.style.width = '100%';
      fragment.append(action);
    }
    gutterLayer.replaceChildren(fragment);
  }
  function decorate() {
    clearDecorations();
    for (const clear of folds.splice(0)) clear();
    gutterLayer.replaceChildren();
    limited = rows.length > 5000;
    if (limited) {
      lineRows = { left: [], right: [] };
      hunkItems = new Map();
      items.forEach((item, index) => {
        if (item.kind === 'row' && item.row.hunk != null && !hunkItems.has(item.row.hunk)) hunkItems.set(item.row.hunk, index);
        if (item.kind === 'fold') for (const side of ['left', 'right']) addFold(editors[side], side, item, folds);
      });
      for (const row of rows) for (const side of ['left', 'right']) {
        const number = lineNumber(row, side);
        if (number != null) lineRows[side][number - 1] = row;
      }
      viewportKey = '';
      scheduleVisible();
      scheduleGutter();
      return;
    }
    if (!rows.length) { scheduleGutter(); return; }
    for (const side of ['left', 'right']) {
      const editor = editors[side];
      let missing = 0, previous = -1;
      const addGap = (line, above) => {
        if (!missing) return;
        const gap = h('div', { class: 'cm-diff-gap', style: { height: (missing * editor.defaultTextHeight()) + 'px' } });
        const widget = editor.addLineWidget(Math.max(0, line), gap, { above, coverGutter: false, noHScroll: true });
        decorations.push(() => widget.clear());
        missing = 0;
      };
      for (const item of items) {
        if (item.kind === 'fold') {
          const first = lineNumber(rows[item.start], side);
          const last = lineNumber(rows[item.start + item.count - 1], side);
          if (first == null || last == null) continue;
          addGap(first - 1, true);
          addFold(editor, side, item, decorations);
          previous = last - 1;
          continue;
        }
        const row = item.row;
        const number = lineNumber(row, side);
        if (number == null) { missing += 1; continue; }
        const line = number - 1;
        addGap(line, true);
        previous = line;
        markRow(editor, side, line, row);
      }
      addGap(previous < 0 ? 0 : previous, previous < 0);
    }
    scheduleGutter();
  }
  return {
    setItems(next, nextRows = []) { items = next; rows = nextRows; decorate(); },
    refresh() { for (const editor of Object.values(editors)) editor.refresh(); scheduleGutter(); },
    syncValues() {
      updating = true;
      try {
        for (const side of ['left', 'right']) {
          const editor = editors[side];
          if (editor.getValue() !== inputs[side].value) {
            clearDecorations();
            editor.setValue(inputs[side].value);
          }
        }
      } finally { updating = false; }
    },
    scrollToItem(index) {
      const item = items[index];
      if (!item) return;
      const row = item.kind === 'row' ? item.row : rows[item.start];
      const pos = positionFor(row, active);
      if (!pos) return;
      const editor = editors[pos.side];
      const top = editor.charCoords({ line: pos.line, ch: 0 }, 'local').top;
      editor.scrollTo(null, Math.max(0, top - editor.getScrollInfo().clientHeight * 0.3));
      const other = editors[pos.side === 'left' ? 'right' : 'left'];
      if (sync) other.scrollTo(null, editor.getScrollInfo().top);
      scheduleGutter();
    },
    reveal(side, offset, end) {
      const editor = editors[side];
      editor.setSelection(editor.posFromIndex(offset), editor.posFromIndex(end), { scroll: true });
    },
    setSyncScroll(value) { sync = Boolean(value); },
    get limited() { return limited; },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      if (visibleFrame) cancelAnimationFrame(visibleFrame);
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      resizeObserver.disconnect();
      clearDecorations();
      for (const clear of folds.splice(0)) clear();
      for (const editor of Object.values(editors)) editor.getWrapperElement().remove();
      gutterLayer.remove();
    }
  };
}
