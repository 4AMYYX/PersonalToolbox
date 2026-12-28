import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { copyText } from '../../core/clipboard.js';
import { confirmDialog } from '../../core/modal.js';
import { capturePageState, restorePageState } from '../../core/page-state.js';
import { variableReference } from '../../../shared/environment.js';
import { debounce, formatMs } from '../../core/format.js';
import { applyAll, applyHunk, compareTexts, inlineSegments, joinLines } from '../../../shared/diff/index.js';
import { createInlinePanes } from './inline-panes.js';
import { createTextSearch } from '../../core/text-search.js';
import { DEFAULT_OPTIONS, checkLimits, loadOptions, saveOptions } from './session.js';

/**
 * 文本对比。
 * 原文区输入后防抖自动对比，双栏虚拟列表展示差异，支持导航、同步滚动、
 * 忽略选项、仅看差异、逐块与批量合并、撤销重做、复制与导出。
 * 文本内容只保留在渲染进程内存中，客户端重启后回到空状态。
 */
const newSessionState = () => ({ left: '', right: '' });

const FOLD_MIN_ROWS = 3;
const UNDO_LIMIT = 50;
const UNDO_LIMIT_LARGE = 10;
const LARGE_TEXT_CHARS = 8 * 1024 * 1024;

/**
 * 生成可见行列表。开启「仅看差异」时，连续的无差异行折叠成一条占位行，
 * 已展开的区间（expandedFolds）保持原样。hunkFirstItem 记录每个差异块首个可见行下标。
 */
function buildVisibleItems(result, onlyDiff, expandedFolds) {
  const items = [];
  const hunkFirstItem = new Map();
  if (!onlyDiff) {
    for (const row of result.rows) {
      if (row.hunk !== null && !hunkFirstItem.has(row.hunk)) hunkFirstItem.set(row.hunk, items.length);
      items.push({ kind: 'row', row });
    }
    return { items, hunkFirstItem };
  }
  let index = 0;
  while (index < result.rows.length) {
    const row = result.rows[index];
    if (row.hunk !== null) {
      if (!hunkFirstItem.has(row.hunk)) hunkFirstItem.set(row.hunk, items.length);
      items.push({ kind: 'row', row });
      index += 1;
      continue;
    }
    let end = index;
    while (end < result.rows.length && result.rows[end].hunk === null) end += 1;
    const count = end - index;
    if (count < FOLD_MIN_ROWS || expandedFolds.has(index)) {
      for (let cursor = index; cursor < end; cursor += 1) items.push({ kind: 'row', row: result.rows[cursor] });
    } else {
      items.push({ kind: 'fold', start: index, count });
    }
    index = end;
  }
  return { items, hunkFirstItem };
}

function hunkFingerprint(hunk) {
  return {
    type: hunk.type,
    leftStart: hunk.leftStart,
    leftEnd: hunk.leftEnd,
    rightStart: hunk.rightStart,
    rightEnd: hunk.rightEnd
  };
}

function mountDiffSession(container, ctx, sessionState, setExpanded) {
    const store = ctx?.store;
    const options = { ...DEFAULT_OPTIONS, ...loadOptions(store) };
    const state = {
      result: null,
      items: [],
      hunkFirstItem: new Map(),
      currentHunk: -1,
      expandedFolds: new Set(),
      durationMs: 0,
      hardLimited: false,
      message: '',
      undo: [],
      redo: [],
      editSessionOpen: false,
      lastTexts: { left: sessionState.left, right: sessionState.right },
      dirty: { left: false, right: false }
    };
    const inlineCache = new WeakMap();

    // ---------- 原文区 ----------
    const leftInput = h('textarea', {
      class: 'textarea diff-source__input',
      spellcheck: 'false',
      placeholder: '在这里粘贴或输入左侧文本…',
      'aria-label': '左侧文本'
    });
    const rightInput = h('textarea', {
      class: 'textarea diff-source__input',
      spellcheck: 'false',
      placeholder: '在这里粘贴或输入右侧文本…',
      'aria-label': '右侧文本'
    });
    leftInput.value = sessionState.left;
    rightInput.value = sessionState.right;

    // ---------- 工具条 ----------
    const button = (label, iconName, onclick, title) =>
      h(
        'button',
        { class: 'btn btn--sm', type: 'button', onclick, title: title || label },
        icon(iconName, 15),
        h('span', { text: label })
      );

    const swapButton = button('交换', 'swap', () => swapSides());
    const prevButton = button('上一处', 'arrow-up', () => goHunk(-1));
    const nextButton = button('下一处', 'arrow-down', () => goHunk(1));
    const compareButton = button('对比', 'refresh', () => runCompare());
    compareButton.hidden = true;
    const countLabel = h('span', { class: 'diff-toolbar__count', text: '尚未对比' });

    const allRightButton = button('全部左→右', 'arrow-right', () => void mergeAll('right'), '右侧全部替换为左侧内容');
    const allLeftButton = button('全部右→左', 'arrow-left', () => void mergeAll('left'), '左侧全部替换为右侧内容');
    const undoButton = button('撤销', 'undo', () => undo());
    const redoButton = button('重做', 'redo', () => redo());
    const expandButton = button('全页展开', 'expand', () => setExpanded(!sessionState.expanded));

    const toggle = (label, checked, onChange) => {
      const input = h('input', { type: 'checkbox', checked, onchange: () => onChange(input.checked) });
      return h('label', { class: 'checkbox' }, input, h('span', { text: label }));
    };

    const toolbar = h(
      'div',
      { class: 'diff-toolbar' },
      h('div', { class: 'diff-toolbar__group' }, swapButton),
      h('div', { class: 'diff-toolbar__group' }, prevButton, nextButton, compareButton, countLabel),
      h(
        'details', { class: 'diff-menu' }, h('summary', {}, icon('settings', 15), '对比选项'),
        h('div', { class: 'diff-menu__body' },
          toggle('仅看差异', options.onlyDiff, (value) => setOption('onlyDiff', value)),
          toggle('同步滚动', options.syncScroll, (value) => setOption('syncScroll', value)),
          toggle('忽略行尾空白', options.ignoreTrailingSpace, (value) => setOption('ignoreTrailingSpace', value)),
          toggle('忽略大小写', options.ignoreCase, (value) => setOption('ignoreCase', value)),
          toggle('忽略空行', options.ignoreBlankLines, (value) => setOption('ignoreBlankLines', value)))
      ),
      h('span', { class: 'diff-toolbar__spacer' }),
      h(
        'details', { class: 'diff-menu' }, h('summary', {}, icon('more', 15), '合并操作'),
        h('div', { class: 'diff-menu__body' }, allRightButton, allLeftButton)
      ),
      h('div', { class: 'diff-toolbar__group' }, undoButton, redoButton), expandButton
    );

    // ---------- 差异视图 ----------
    const leftBody = h('div', { class: 'diff-pane__body', dataset: { side: 'left' } });
    const rightBody = h('div', { class: 'diff-pane__body', dataset: { side: 'right' } });
    const gutterBody = h('div', { class: 'diff-hunk-actions__body' });

    const panes = createInlinePanes({
      leftBody,
      rightBody,
      gutterBody,
      inputs: { left: leftInput, right: rightInput },
      inlineFor,
      renderGutter: (item, index) => buildGutter(item, index),
      expandFold,
      onEdit: (side) => {
        (side === 'left' ? leftInput : rightInput).dispatchEvent(new Event('input', { bubbles: true }));
      },
      onUndo: undo,
      onRedo: redo,
      onNavigate: goHunk,
      onMerge: (side) => {
        if (state.result && state.currentHunk >= 0) {
          void mergeHunk(hunkFingerprint(state.result.hunks[state.currentHunk]), side);
        }
      }
    });
    panes.setSyncScroll(options.syncScroll);

    const paneHead = (title, side) => h('div', { class: 'diff-pane__head' }, h('span', { text: title }),
      h('span', { class: 'panel__spacer' }), ...[['copy','复制', () => copySide(side)], ['save','导出', () => void exportSide(side)],
        ['trash','清空', () => clearSide(side)]].map(
        ([glyph, label, action]) => h('button', { class: 'icon-btn', type: 'button', title: label + title,
          'aria-label': label + title, onclick: action }, icon(glyph, 15))));
    const panesHost = h(
      'div',
      { class: 'diff-panes', tabindex: '0', onkeydown: onPanesKeyDown },
      h('section', { class: 'diff-pane' }, paneHead('左侧', 'left'), leftBody),
      h('div', { class: 'diff-hunk-actions' }, h('div', { class: 'diff-hunk-actions__head' }), gutterBody),
      h('section', { class: 'diff-pane' }, paneHead('右侧', 'right'), rightBody)
    );

    const statusText = h('span', { class: 'diff-statusbar__text', text: '尚未对比' });
    const statusbar = h(
      'div',
      { class: 'diff-statusbar' },
      statusText,
      h(
        'div',
        { class: 'diff-statusbar__legend' },
        h('span', { class: 'diff-legend diff-legend--add', text: '新增' }),
        h('span', { class: 'diff-legend diff-legend--del', text: '删除' }),
        h('span', { class: 'diff-legend diff-legend--mod', text: '修改' })
      )
    );

    const source = h('div', { hidden: true, class: 'diff-source-storage' }, leftInput, rightInput);

    const page = h(
      'div',
      { class: 'diff-session' },
      source,
      toolbar,
      panesHost,
      statusbar
    );

    // ---------- 渲染 ----------
    function compareOptions() {
      return {
        ignoreTrailingSpace: options.ignoreTrailingSpace,
        ignoreCase: options.ignoreCase,
        ignoreBlankLines: options.ignoreBlankLines
      };
    }

    function currentTexts() {
      return { left: leftInput.value, right: rightInput.value };
    }

    function clearSide(side) {
      if (!currentTexts()[side]) return;
      state.lastTexts = currentTexts();
      pushUndo(side === 'left' ? '清空左侧' : '清空右侧');
      state.editSessionOpen = false;
      writeSide(side, '');
      void runCompare();
    }

    function inlineFor(row) {
      if (row.type !== 'mod' || row.leftText === null || row.rightText === null) return null;
      let cached = inlineCache.get(row);
      if (!cached) {
        cached = inlineSegments(row.leftText, row.rightText);
        inlineCache.set(row, cached);
      }
      return cached;
    }

    function buildGutter(item, index) {
      const row = h('div', { class: 'diff-hunk-actions__row' });
      if (item.kind !== 'row' || item.row.hunk === null) return row;
      if (state.hunkFirstItem.get(item.row.hunk) !== index) return row;
      const fingerprint = hunkFingerprint(state.result.hunks[item.row.hunk]);
      row.append(
        h(
          'button',
          {
            class: 'diff-hunk-action diff-hunk-action--right',
            type: 'button',
            title: '用左侧内容覆盖右侧',
            'aria-label': '用左侧内容覆盖右侧',
            onclick: () => mergeHunk(fingerprint, 'right')
          },
          icon('arrow-right', 12)
        ),
        h(
          'button',
          {
            class: 'diff-hunk-action diff-hunk-action--left',
            type: 'button',
            title: '用右侧内容覆盖左侧',
            'aria-label': '用右侧内容覆盖左侧',
            onclick: () => mergeHunk(fingerprint, 'left')
          },
          icon('arrow-left', 12)
        )
      );
      return row;
    }

    function updateToolbar() {
      const total = state.result ? state.result.hunks.length : 0;
      prevButton.disabled = total === 0;
      nextButton.disabled = total === 0;
      allRightButton.disabled = total === 0;
      allLeftButton.disabled = total === 0;
      undoButton.disabled = state.undo.length === 0;
      redoButton.disabled = state.redo.length === 0;
      if (!state.result) countLabel.textContent = state.message ? '未对比' : '尚未对比';
      else if (total === 0) countLabel.textContent = '无差异';
      else if (state.currentHunk < 0) countLabel.textContent = '共 ' + total + ' 处';
      else countLabel.textContent = '第 ' + (state.currentHunk + 1) + '/' + total + ' 处';
    }

    function updateStatus() {
      const extras = [];
      if (state.undo.length > 0) extras.push('可撤销 ' + state.undo.length + ' 步');
      if (state.dirty.left) extras.push('左侧已修改（未导出）');
      if (state.dirty.right) extras.push('右侧已修改（未导出）');
      if (panes.limited) extras.push('大文本仅高亮可见行');
      if (state.result && (variableReference(leftInput.value) || variableReference(rightInput.value))) {
        extras.push('环境变量按解析值比较，引用文本不标注差异');
      }
      if (!state.result) {
        statusText.textContent = [state.message || '在左右对比框输入文本后自动对比'].concat(extras).join(' · ');
        return;
      }
      const { stats, approximate, eolNormalized } = state.result;
      const parts = [];
      if (stats.total === 0) {
        parts.push('两侧内容相同');
      } else {
        parts.push('新增 ' + stats.addedLines, '删除 ' + stats.deletedLines, '修改 ' + stats.modifiedLines, '共 ' + stats.total + ' 处');
      }
      parts.push('耗时 ' + formatMs(state.durationMs));
      if (approximate) parts.push('结果为近似');
      if (eolNormalized) parts.push('已统一换行符');
      statusText.textContent = parts.concat(extras).join(' · ');
    }

    function rebuild() {
      if (state.result) {
        const built = buildVisibleItems(state.result, options.onlyDiff, state.expandedFolds);
        state.items = built.items;
        state.hunkFirstItem = built.hunkFirstItem;
      } else {
        state.items = [];
        state.hunkFirstItem = new Map();
      }
      const canDecorate = state.result && !variableReference(leftInput.value) && !variableReference(rightInput.value);
      panes.setItems(canDecorate ? state.items : [], canDecorate ? state.result.rows : []);
      updateToolbar();
      updateStatus();
    }

    // ---------- 对比 ----------
    function resetResult(message) {
      state.result = null;
      state.currentHunk = -1;
      state.expandedFolds.clear();
      state.message = message || '';
      rebuild();
    }

    let compareGeneration = 0;
    async function resolvedTexts(texts) {
      const resolve = value => variableReference(value) ? window.toolbox.environment.resolvePublic(value) : value;
      const [left, right] = await Promise.all([resolve(texts.left), resolve(texts.right)]);
      return { left, right };
    }
    async function runCompare() {
      const generation = ++compareGeneration;
      const original = currentTexts();
      if (!original.left || !original.right) {
        state.lastTexts = original;
        state.hardLimited = false;
        compareButton.hidden = true;
        resetResult('');
        return;
      }
      let texts = original;
      if (variableReference(original.left) || variableReference(original.right)) {
        try { texts = await resolvedTexts(original); }
        catch (error) { if (generation === compareGeneration) resetResult(error.message); return; }
        if (generation !== compareGeneration || currentTexts().left !== original.left || currentTexts().right !== original.right) return;
      }
      const { left, right } = texts;
      state.lastTexts = original;
      if (!left && !right) {
        state.hardLimited = false;
        compareButton.hidden = true;
        resetResult('');
        return;
      }
      const limit = checkLimits(left, right);
      if (!limit.ok) {
        compareButton.hidden = Boolean(limit.hard);
        if (limit.hard && !state.hardLimited) toast(limit.message, { tone: 'error' });
        state.hardLimited = Boolean(limit.hard);
        resetResult(limit.message);
        return;
      }
      state.hardLimited = false;
      compareButton.hidden = true;
      const started = performance.now();
      state.result = compareTexts(left, right, compareOptions());
      state.durationMs = performance.now() - started;
      state.currentHunk = -1;
      state.expandedFolds.clear();
      state.message = '';
      rebuild();
    }

    const scheduleCompare = debounce(runCompare, 300);

    function syncMeta() {
      sessionState.left = leftInput.value;
      sessionState.right = rightInput.value;
      panes.syncValues();
    }

    function onInput() {
      if (!state.editSessionOpen) {
        state.lastTexts = { left: sessionState.left, right: sessionState.right };
        pushUndo('手动编辑');
        state.editSessionOpen = true;
      }
      state.dirty.left = true;
      state.dirty.right = true;
      syncMeta();
      resetResult('');
      if (!leftInput.value || !rightInput.value) {
        scheduleCompare.cancel();
        void runCompare();
      } else scheduleCompare();
    }

    function setOption(key, value) {
      options[key] = Boolean(value);
      saveOptions(store, options);
      if (key === 'syncScroll') {
        panes.setSyncScroll(options.syncScroll);
        return;
      }
      if (key === 'onlyDiff') {
        state.expandedFolds.clear();
        rebuild();
        return;
      }
      if (state.result || state.message) runCompare();
      else scheduleCompare();
    }

    function swapSides() {
      if (leftInput.value === rightInput.value) return;
      state.lastTexts = currentTexts();
      pushUndo('交换左右侧');
      state.editSessionOpen = false;
      const left = leftInput.value;
      leftInput.value = rightInput.value;
      rightInput.value = left;
      state.dirty.left = true;
      state.dirty.right = true;
      syncMeta();
      runCompare();
    }

    function copySide(side) {
      const value = side === 'left' ? leftInput.value : rightInput.value;
      void copyText(value, side === 'left' ? '左侧文本已复制' : '右侧文本已复制');
    }

    async function exportSide(side) {
      const isLeft = side === 'left';
      const content = isLeft ? leftInput.value : rightInput.value;
      if (!content) {
        toast('没有可导出的内容', { tone: 'warning' });
        return;
      }
      try {
        const result = await window.toolbox.file.saveText({
          content,
          defaultName: isLeft ? 'diff-left.txt' : 'diff-right.txt',
          title: isLeft ? '导出左侧文本' : '导出右侧文本',
          filters: [
            { name: '文本', extensions: ['txt'] },
            { name: '全部文件', extensions: ['*'] }
          ]
        });
        if (result?.saved) {
          state.dirty[side] = false;
          updateStatus();
          toast('已导出到 ' + result.path, { tone: 'success' });
        }
      } catch (error) {
        toast('导出失败：' + (error?.message || error), { tone: 'error' });
      }
    }

    // ---------- 导航 ----------
    function setCurrentHunk(index, scroll) {
      state.currentHunk = index;
      updateToolbar();
      if (scroll) {
        const itemIndex = state.hunkFirstItem.get(index);
        if (itemIndex !== undefined) panes.scrollToItem(itemIndex);
        else panes.refresh();
      } else {
        panes.refresh();
      }
    }

    function goHunk(step) {
      const total = state.result ? state.result.hunks.length : 0;
      if (total === 0) return;
      if (state.currentHunk < 0) {
        setCurrentHunk(step > 0 ? 0 : total - 1, true);
        return;
      }
      const next = state.currentHunk + step;
      if (next < 0) {
        toast('已到第一处差异', { tone: 'info' });
        setCurrentHunk(total - 1, true);
        return;
      }
      if (next >= total) {
        toast('已到最后一处差异', { tone: 'info' });
        setCurrentHunk(0, true);
        return;
      }
      setCurrentHunk(next, true);
    }

    function expandFold(start) {
      state.expandedFolds.add(start);
      rebuild();
    }

    // ---------- 合并与撤销 ----------
    function pushUndo(label) {
      const large = Math.max(leftInput.value.length, rightInput.value.length) > LARGE_TEXT_CHARS;
      state.undo.push({ ...state.lastTexts, label });
      if (state.undo.length > (large ? UNDO_LIMIT_LARGE : UNDO_LIMIT)) state.undo.shift();
      state.redo.length = 0;
    }

    function writeSide(side, text) {
      const input = side === 'left' ? leftInput : rightInput;
      input.value = text;
      sessionState[side] = text;
      state.dirty[side] = true;
      syncMeta();
    }

    function applyTexts(texts) {
      leftInput.value = texts.left;
      rightInput.value = texts.right;
      state.dirty.left = true;
      state.dirty.right = true;
      syncMeta();
      runCompare();
    }

    function anchorCurrent(side, position) {
      const hunks = state.result ? state.result.hunks : [];
      if (hunks.length === 0) {
        state.currentHunk = -1;
        updateToolbar();
        return;
      }
      let best = 0;
      let bestDistance = Infinity;
      hunks.forEach((hunk, index) => {
        const start = side === 'left' ? hunk.leftStart : hunk.rightStart;
        const distance = Math.abs(start - position);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      });
      state.currentHunk = best;
      updateToolbar();
      panes.refresh();
    }

    async function mergeHunk(fingerprint, target) {
      const original = currentTexts();
      let texts;
      try { texts = await resolvedTexts(original); } catch (error) { toast(error.message, { tone: 'error' }); return; }
      if (currentTexts().left !== original.left || currentTexts().right !== original.right) return;
      const { left, right } = texts;
      const fresh = compareTexts(left, right, compareOptions());
      const hunk = fresh.hunks.find(
        (item) =>
          item.type === fingerprint.type &&
          item.leftStart === fingerprint.leftStart &&
          item.leftEnd === fingerprint.leftEnd &&
          item.rightStart === fingerprint.rightStart &&
          item.rightEnd === fingerprint.rightEnd
      );
      if (!hunk) {
        toast('内容已变化，请重试', { tone: 'warning' });
        runCompare();
        return;
      }
      const isLeft = target === 'left';
      const sourceLines = isLeft ? fresh.right.lines : fresh.left.lines;
      const targetLines = isLeft ? fresh.left.lines : fresh.right.lines;
      const meta = isLeft ? fresh.left : fresh.right;
      const position = isLeft ? hunk.leftStart : hunk.rightStart;
      const merged = applyHunk(target, targetLines, sourceLines, hunk);
      state.lastTexts = original;
      pushUndo(isLeft ? '右侧覆盖左侧' : '左侧覆盖右侧');
      state.editSessionOpen = false;
      writeSide(target, joinLines(merged, { eol: meta.eol, trailingNewline: meta.trailingNewline }));
      await runCompare();
      anchorCurrent(target, position);
    }

    async function mergeAll(target) {
      const isLeft = target === 'left';
      const original = currentTexts();
      if (!original.left && !original.right) return;
      const confirmed = await confirmDialog({
        title: isLeft ? '全部用右侧覆盖左侧' : '全部用左侧覆盖右侧',
        description: isLeft ? '左侧将变得与右侧完全一致，可用撤销恢复。' : '右侧将变得与左侧完全一致，可用撤销恢复。',
        confirmText: '全部覆盖',
        cancelText: '取消'
      });
      if (!confirmed) return;
      let texts;
      try { texts = await resolvedTexts(original); } catch (error) { toast(error.message, { tone: 'error' }); return; }
      if (currentTexts().left !== original.left || currentTexts().right !== original.right) return;
      const { left, right } = texts;
      const fresh = compareTexts(left, right, compareOptions());
      if (fresh.hunks.length === 0) {
        toast('两侧没有差异', { tone: 'info' });
        return;
      }
      const meta = isLeft ? fresh.left : fresh.right;
      const merged = applyAll(target, fresh.left.lines, fresh.right.lines, fresh.hunks);
      state.lastTexts = original;
      pushUndo(isLeft ? '全部右侧覆盖左侧' : '全部左侧覆盖右侧');
      state.editSessionOpen = false;
      writeSide(target, joinLines(merged, { eol: meta.eol, trailingNewline: meta.trailingNewline }));
      runCompare();
    }

    function undo() {
      const entry = state.undo.pop();
      if (!entry) return;
      state.redo.push({ ...currentTexts(), label: entry.label });
      state.editSessionOpen = false;
      applyTexts(entry);
      toast('已撤销：' + entry.label, { tone: 'info' });
    }

    function redo() {
      const entry = state.redo.pop();
      if (!entry) return;
      state.undo.push({ ...currentTexts(), label: entry.label });
      state.editSessionOpen = false;
      applyTexts(entry);
      toast('已重做：' + entry.label, { tone: 'info' });
    }

    // ---------- 键盘与生命周期 ----------
    function onPanesKeyDown(event) {
      if (event.defaultPrevented) return;
      const key = event.key;
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (key === 'ArrowDown') {
          event.preventDefault();
          goHunk(1);
        } else if (key === 'ArrowUp') {
          event.preventDefault();
          goHunk(-1);
        } else if ((key === 'ArrowRight' || key === 'ArrowLeft') && state.result && state.currentHunk >= 0) {
          event.preventDefault();
          const fingerprint = hunkFingerprint(state.result.hunks[state.currentHunk]);
          mergeHunk(fingerprint, key === 'ArrowRight' ? 'right' : 'left');
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        const lower = key.toLowerCase();
        if (lower === 'z') {
          event.preventDefault();
          undo();
        } else if (lower === 'y') {
          event.preventDefault();
          redo();
        }
      }
    }

    function onResize() {
      panes.refresh();
    }

    let attached = false;
    function onMenuPointer(event) {
      for (const menu of toolbar.querySelectorAll('.diff-menu[open]')) {
        if (!menu.contains(event.target)) menu.open = false;
      }
    }
    function onMenuKey(event) {
      if (event.key !== 'Escape') return;
      const menu = toolbar.querySelector('.diff-menu[open]');
      if (!menu) return;
      event.preventDefault(); event.stopPropagation();
      menu.open = false; menu.querySelector('summary').focus();
    }
    toolbar.addEventListener('click', (event) => {
      const menu = event.target.closest('.diff-menu');
      if (event.target.closest('.diff-menu__body button') && menu) menu.open = false;
    });
    for (const menu of toolbar.querySelectorAll('.diff-menu')) {
      menu.addEventListener('toggle', () => {
        if (menu.open) for (const other of toolbar.querySelectorAll('.diff-menu[open]')) if (other !== menu) other.open = false;
      });
    }
    function attach() {
      if (attached) return;
      attached = true;
      window.addEventListener('resize', onResize);
      document.addEventListener('pointerdown', onMenuPointer);
      document.addEventListener('keydown', onMenuKey);
    }
    function detach() {
      if (!attached) return;
      attached = false;
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerdown', onMenuPointer);
      document.removeEventListener('keydown', onMenuKey);
      for (const menu of toolbar.querySelectorAll('.diff-menu[open]')) menu.open = false;
    }

    leftInput.addEventListener('input', onInput);
    rightInput.addEventListener('input', onInput);
    leftInput.addEventListener('blur', () => { state.editSessionOpen = false; });
    rightInput.addEventListener('blur', () => { state.editSessionOpen = false; });
    syncMeta();
    rebuild();
    attach();
    if (sessionState.left || sessionState.right) scheduleCompare();

    container.appendChild(page);
    const search = createTextSearch(page, {
      getTargets: () => [leftInput, rightInput],
      includeHiddenControls: true,
      getPaintTargets: () => [...page.querySelectorAll('.CodeMirror-code')],
      captureFocus() {
        const editor = document.activeElement.closest?.('.CodeMirror')?.CodeMirror;
        return editor ? { editor, value: editor.getValue(), selections: editor.listSelections() } : null;
      },
      restoreFocus(saved) {
        if (!saved?.editor.getWrapperElement().isConnected) return false;
        if (saved.value === saved.editor.getValue()) saved.editor.setSelections(saved.selections);
        saved.editor.focus();
        return true;
      },
      onNavigate(match) {
        if (!match.control) return;
        const side = match.control === leftInput ? 'left' : 'right';
        if (!state.result) { panes.reveal(side, match.start, match.end); return; }
        const line = match.control.value.slice(0, match.start).split('\n').length;
        const rowIndex = state.result.rows.findIndex(row => row[side === 'left' ? 'leftNo' : 'rightNo'] === line);
        if (rowIndex < 0) return;
        const fold = state.items.find(item => item.kind === 'fold' && rowIndex >= item.start && rowIndex < item.start + item.count);
        if (fold) { state.expandedFolds.add(fold.start); rebuild(); }
        panes.reveal(side, match.start, match.end);
        const itemIndex = state.items.findIndex(item => item.kind === 'row' && item.row === state.result.rows[rowIndex]);
        if (itemIndex >= 0) panes.scrollToItem(itemIndex);
      }
    });

    const dispose = () => {
      search.destroy();
      detach();
      scheduleCompare.cancel();
      panes.destroy();
    };
    dispose.activate = () => {
      search.activate();
      attach();
      panes.refresh();
      if (variableReference(leftInput.value) || variableReference(rightInput.value)) void runCompare();
    };
    dispose.deactivate = () => { search.deactivate(); detach(); };
    dispose.setExpanded = (expanded) => {
      sessionState.expanded = expanded;
      expandButton.replaceChildren(icon(expanded ? 'collapse' : 'expand', 15),
        h('span', { text: expanded ? '退出展开' : '全页展开' }));
      expandButton.setAttribute('aria-pressed', String(expanded));
      requestAnimationFrame(() => panes.refresh());
    };
    dispose.hasWork = () => Boolean(leftInput.value || rightInput.value);
    dispose.focusExpand = () => expandButton.focus({ preventScroll: true });
    return dispose;
}

export default {
  id: 'diff-tool', title: '文本对比', group: '文本工具', icon: 'diff', order: 32,
  description: '两段文本的差异对比与合并', keywords: ['diff', '对比', '比较', '文本', '合并'], keepAlive: true,
  mount(container, ctx) {
    const tabs = h('div', { class: 'diff-tabs', role: 'tablist', 'aria-label': '对比页签' });
    const host = h('div', { class: 'diff-session-host' });
    const page = h('div', { class: 'page page--wide diff-page' },
      h('header', { class: 'page-head' }, h('div', { class: 'page-head__main' },
        h('span', { class: 'page-head__icon page-head__icon--blue' }, icon('diff', 20)),
        h('div', {}, h('h1', { text: '文本对比' }), h('p', { text: '对比两段文本，定位并合并差异。' })))), tabs, host);
    container.appendChild(page);
    const entries = [];
    let active = null, nextId = 1, closing = false, disposed = false, expanded = false;

    function setExpanded(value) {
      expanded = Boolean(value);
      page.classList.toggle('is-diff-expanded', expanded);
      active?.cleanup.setExpanded(expanded);
      active?.cleanup.activate?.();
      if (!expanded) active?.cleanup.focusExpand();
    }
    function suspend(entry) {
      entry.pageState = capturePageState(entry.root);
      entry.cleanup.deactivate?.();
      entry.root.remove();
    }
    function resume(entry) {
      host.appendChild(entry.root);
      entry.cleanup.activate?.();
      restorePageState(entry.pageState);
    }
    function select(entry) {
      if (!entry || active === entry) return;
      if (expanded) setExpanded(false);
      if (active) suspend(active);
      active = entry;
      resume(entry);
      renderTabs();
    }
    async function close(entry) {
      if (closing) return;
      closing = true;
      try {
        const position = entries.indexOf(entry);
        if (position < 0) return;
        if (entry.cleanup.hasWork() && !await confirmDialog({ title: `关闭对比 ${position + 1}？`,
          description: '此页签的两侧文本和撤销记录将被丢弃。', confirmText: '关闭页签', cancelText: '取消', danger: true })) return;
        if (disposed) return;
        if (entry === active) {
          if (expanded) setExpanded(false);
          suspend(entry); active = null;
        }
        entry.cleanup();
        entries.splice(position, 1);
        if (!entries.length) add();
        else if (!active) select(entries[Math.min(position, entries.length - 1)]);
        else renderTabs();
      } finally { closing = false; }
    }
    function renderTabs() {
      tabs.replaceChildren(...entries.map((entry, index) => h('div', { class: `diff-tab-group${entry === active ? ' is-active' : ''}` },
        h('button', { class: 'diff-tab', type: 'button', role: 'tab', 'aria-selected': String(entry === active),
          'aria-controls': `diff-panel-${entry.id}`, tabIndex: entry === active ? 0 : -1,
          onclick: () => select(entry), text: `对比 ${index + 1}` }),
        h('button', { class: 'diff-tab-close', type: 'button', 'aria-label': `关闭对比 ${index + 1}`,
          onclick: () => void close(entry) }, icon('close', 12)))),
      h('button', { class: 'diff-tab-add', type: 'button', 'aria-label': '新增对比', onclick: () => add() }, icon('plus', 15), '新增对比'));
    }
    function add() {
      if (expanded) setExpanded(false);
      if (active) suspend(active);
      const id = nextId++;
      const root = h('div', { class: 'diff-session-panel', id: `diff-panel-${id}`, role: 'tabpanel' });
      host.appendChild(root);
      const entry = { id, root, pageState: null, cleanup: mountDiffSession(root, ctx, newSessionState(), setExpanded) };
      entries.push(entry); active = entry; renderTabs();
    }
    tabs.addEventListener('keydown', (event) => {
      if (!event.target.matches('[role="tab"]') || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const index = entries.indexOf(active);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + entries.length) % entries.length;
      select(entries[next]); tabs.querySelector('[aria-selected="true"]')?.focus();
    });
    function onKey(event) {
      if (expanded && page.isConnected && event.key === 'Escape' && !event.defaultPrevented &&
        !page.querySelector('.diff-menu[open]') && !document.querySelector('.modal-overlay.is-open')) {
        event.preventDefault(); setExpanded(false);
      }
    }
    document.addEventListener('keydown', onKey);
    add();
    const cleanup = () => {
      disposed = true; document.removeEventListener('keydown', onKey);
      for (const entry of entries) entry.cleanup();
      page.remove();
    };
    cleanup.deactivate = () => { if (active) active.cleanup.deactivate?.(); };
    cleanup.activate = () => { if (active) active.cleanup.activate?.(); };
    return cleanup;
  }
};
