/**
 * 合并操作：把一侧某个差异块的内容写入另一侧。
 * 区间都是原始行下标 [start, end)，与 groupHunks 的输出一致。
 */

function ranges(target, hunk) {
  if (target === 'left') {
    return { tStart: hunk.leftStart, tEnd: hunk.leftEnd, sStart: hunk.rightStart, sEnd: hunk.rightEnd };
  }
  if (target === 'right') {
    return { tStart: hunk.rightStart, tEnd: hunk.rightEnd, sStart: hunk.leftStart, sEnd: hunk.leftEnd };
  }
  throw new Error('合并目标必须是 left 或 right');
}

function assertRange(lines, start, end, label) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > lines.length) {
    throw new Error(label + '行区间不合法');
  }
}

/**
 * 把来源侧差异块的内容写入目标侧，返回新的行数组，不改动入参。
 * 块类型不影响语义：修改是替换，仅一侧有则是插入或删除。
 */
export function applyHunk(target, targetLines, sourceLines, hunk) {
  const range = ranges(target, hunk);
  assertRange(targetLines, range.tStart, range.tEnd, '目标');
  assertRange(sourceLines, range.sStart, range.sEnd, '来源');
  return targetLines.slice(0, range.tStart).concat(sourceLines.slice(range.sStart, range.sEnd), targetLines.slice(range.tEnd));
}

/** 批量合并所有差异块：从后往前套用，目标侧区间不会因前面的写入而漂移。 */
export function applyAll(target, leftLines, rightLines, hunks) {
  if (target !== 'left' && target !== 'right') throw new Error('合并目标必须是 left 或 right');
  const isLeft = target === 'left';
  const ordered = hunks
    .slice()
    .sort((x, y) => (isLeft ? y.leftStart - x.leftStart : y.rightStart - x.rightStart));
  const source = isLeft ? rightLines : leftLines;
  let lines = isLeft ? leftLines : rightLines;
  for (const hunk of ordered) {
    const range = ranges(target, hunk);
    assertRange(lines, range.tStart, range.tEnd, '目标');
    assertRange(source, range.sStart, range.sEnd, '来源');
    lines = lines.slice(0, range.tStart).concat(source.slice(range.sStart, range.sEnd), lines.slice(range.tEnd));
  }
  return lines;
}
