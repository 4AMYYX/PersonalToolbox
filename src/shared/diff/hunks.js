/**
 * 把差异操作还原成对齐后的展示行，并归并出差异块。
 *
 * 行类型：
 *   equal   两侧相同
 *   add     仅右侧有
 *   del     仅左侧有
 *   mod     相邻的删除与新增配对成的修改
 *   ignored 开启「忽略空行」时被排除在比较之外的行，只展示、不计入差异
 *
 * leftIndex / rightIndex 是「参与比较的行」到「原始行下标」的映射；
 * 不忽略空行时就是恒等映射。
 */

function makeRow(type, leftIndex, rightIndex, leftText, rightText) {
  return {
    type,
    leftNo: leftIndex === null ? null : leftIndex + 1,
    rightNo: rightIndex === null ? null : rightIndex + 1,
    leftText,
    rightText,
    inline: null,
    hunk: null
  };
}

function gapTarget(indexMap, filteredPosition, lineCount) {
  return filteredPosition < indexMap.length ? indexMap[filteredPosition] : lineCount;
}

export function buildRows(ops, leftLines, rightLines, leftIndex, rightIndex) {
  const rows = [];
  let i = 0;
  let j = 0;

  const flushLeft = (to) => {
    while (i < to) {
      rows.push(makeRow('ignored', i, null, leftLines[i], null));
      i += 1;
    }
  };
  const flushRight = (to) => {
    while (j < to) {
      rows.push(makeRow('ignored', null, j, null, rightLines[j]));
      j += 1;
    }
  };

  for (let k = 0; k < ops.length; k += 1) {
    const op = ops[k];
    const next = ops[k + 1];

    if (op.type === 'equal') {
      const count = op.aEnd - op.aStart;
      for (let t = 0; t < count; t += 1) {
        const li = leftIndex[op.aStart + t];
        const ri = rightIndex[op.bStart + t];
        flushLeft(li);
        flushRight(ri);
        rows.push(makeRow('equal', li, ri, leftLines[li], rightLines[ri]));
        i = li + 1;
        j = ri + 1;
      }
      continue;
    }

    if (op.type === 'del') {
      const ins = next && next.type === 'ins' && next.aStart === op.aEnd && next.bStart === op.bStart ? next : null;
      const delCount = op.aEnd - op.aStart;
      const insCount = ins ? ins.bEnd - ins.bStart : 0;
      const pairCount = Math.min(delCount, insCount);

      flushLeft(leftIndex[op.aStart]);
      flushRight(ins ? rightIndex[ins.bStart] : gapTarget(rightIndex, op.bStart, rightLines.length));

      for (let t = 0; t < pairCount; t += 1) {
        const li = leftIndex[op.aStart + t];
        const ri = rightIndex[ins.bStart + t];
        flushLeft(li);
        flushRight(ri);
        rows.push(makeRow('mod', li, ri, leftLines[li], rightLines[ri]));
        i = li + 1;
        j = ri + 1;
      }
      for (let t = pairCount; t < delCount; t += 1) {
        const li = leftIndex[op.aStart + t];
        flushLeft(li);
        rows.push(makeRow('del', li, null, leftLines[li], null));
        i = li + 1;
      }
      for (let t = pairCount; t < insCount; t += 1) {
        const ri = rightIndex[ins.bStart + t];
        flushRight(ri);
        rows.push(makeRow('add', null, ri, null, rightLines[ri]));
        j = ri + 1;
      }
      if (ins) k += 1;
      continue;
    }

    // 没有可配对删除的新增
    const insCount = op.bEnd - op.bStart;
    flushLeft(gapTarget(leftIndex, op.aStart, leftLines.length));
    flushRight(rightIndex[op.bStart]);
    for (let t = 0; t < insCount; t += 1) {
      const ri = rightIndex[op.bStart + t];
      flushRight(ri);
      rows.push(makeRow('add', null, ri, null, rightLines[ri]));
      j = ri + 1;
    }
  }

  flushLeft(leftLines.length);
  flushRight(rightLines.length);
  return rows;
}

const CHANGE_TYPES = new Set(['add', 'del', 'mod']);

/**
 * 连续的变化行归并为一个差异块。
 * leftStart / leftEnd / rightStart / rightEnd 是原始行下标区间 [start, end)，
 * 可直接交给 applyHunk 使用；同时给每一行标注所属差异块。
 */
export function groupHunks(rows) {
  const hunks = [];
  let leftPos = 0;
  let rightPos = 0;
  let current = null;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (CHANGE_TYPES.has(row.type)) {
      if (!current) {
        current = {
          index: hunks.length,
          type: 'mixed',
          leftStart: leftPos,
          leftEnd: leftPos,
          rightStart: rightPos,
          rightEnd: rightPos,
          rowStart: index,
          rowEnd: index + 1,
          counts: { add: 0, del: 0, mod: 0 }
        };
        hunks.push(current);
      }
      current.rowEnd = index + 1;
      current.counts[row.type] += 1;
      row.hunk = current.index;
    } else {
      current = null;
      row.hunk = null;
    }
    if (row.leftNo !== null) leftPos += 1;
    if (row.rightNo !== null) rightPos += 1;
    if (current) {
      current.leftEnd = leftPos;
      current.rightEnd = rightPos;
    }
  }

  for (const hunk of hunks) {
    const { add, del, mod } = hunk.counts;
    if (add === 0 && del === 0) hunk.type = 'mod';
    else if (mod === 0 && del === 0) hunk.type = 'add';
    else if (mod === 0 && add === 0) hunk.type = 'del';
    else hunk.type = 'mixed';
  }
  return hunks;
}

/** 差异统计：按块统计类型，按行统计新增、删除与修改。 */
export function summarize(hunks) {
  const stats = {
    total: hunks.length,
    add: 0,
    del: 0,
    mod: 0,
    mixed: 0,
    addedLines: 0,
    deletedLines: 0,
    modifiedLines: 0
  };
  for (const hunk of hunks) {
    stats[hunk.type] += 1;
    stats.addedLines += hunk.counts.add;
    stats.deletedLines += hunk.counts.del;
    stats.modifiedLines += hunk.counts.mod;
  }
  return stats;
}
