/**
 * 文本对比纯逻辑入口。视图层只调用 compareTexts、inlineSegments 与合并函数，
 * 这里不依赖 DOM 或 Electron，可直接用 node:test 覆盖。
 */

import { compareKey, detectEol, encodeLines, hasTrailingNewline, isBlankLine, splitLines } from './normalize.js';
import { diffIds } from './myers.js';
import { buildRows, groupHunks, summarize } from './hunks.js';

export {
  compareKey,
  detectEol,
  encodeLines,
  hasTrailingNewline,
  isBlankLine,
  joinLines,
  normalizeEol,
  splitLines
} from './normalize.js';
export { diffIds } from './myers.js';
export { buildRows, groupHunks, summarize } from './hunks.js';
export { inlineSegments } from './inline.js';
export { applyAll, applyHunk } from './merge.js';

export const DEFAULT_OPTIONS = Object.freeze({
  ignoreTrailingSpace: false,
  ignoreCase: false,
  ignoreBlankLines: false
});

function compareIndexes(lines, ignoreBlankLines) {
  const result = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (ignoreBlankLines && isBlankLine(lines[i])) continue;
    result.push(i);
  }
  return result;
}

/**
 * 比较两段文本，返回对齐后的行、差异块与统计。
 *
 * 忽略选项只影响比较键与参与比较的行，不改动原文：
 * 合并与导出始终基于原始行数组。
 */
export function compareTexts(left, right, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const leftLines = splitLines(left);
  const rightLines = splitLines(right);
  const leftIndex = compareIndexes(leftLines, opts.ignoreBlankLines);
  const rightIndex = compareIndexes(rightLines, opts.ignoreBlankLines);
  const { leftIds, rightIds } = encodeLines(
    leftIndex.map((index) => compareKey(leftLines[index], opts)),
    rightIndex.map((index) => compareKey(rightLines[index], opts))
  );
  const { ops, approximate } = diffIds(leftIds, rightIds, {
    maxD: options.maxD,
    maxOperations: options.maxOperations
  });
  const rows = buildRows(ops, leftLines, rightLines, leftIndex, rightIndex);
  const hunks = groupHunks(rows);
  return {
    left: { lines: leftLines, eol: detectEol(left), trailingNewline: hasTrailingNewline(left) },
    right: { lines: rightLines, eol: detectEol(right), trailingNewline: hasTrailingNewline(right) },
    rows,
    hunks,
    stats: summarize(hunks),
    approximate,
    eolNormalized: detectEol(left) !== '\n' || detectEol(right) !== '\n',
    options: opts
  };
}
