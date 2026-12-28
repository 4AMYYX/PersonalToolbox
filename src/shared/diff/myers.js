/**
 * 整数 id 序列的差异计算，是行级对比的核心。
 *
 * 1. 先剥离公共前后缀；
 * 2. 中间部分用 Myers 中间蛇做线性空间分治，结果是编辑距离最小的差异；
 * 3. 单次搜索超出 maxD 或全局预算时，改用「两侧唯一公共行」做锚点分段重试；
 * 4. 仍超出预算或递归过深时，整段按「删除 + 新增」处理，并标记 approximate。
 *
 * 输出操作序列覆盖两侧全部元素且首尾相接：
 *   equal: a[aStart, aEnd) 与 b[bStart, bEnd) 一一对应
 *   del:   删除 a[aStart, aEnd)，b 位置不变
 *   ins:   在 a 位置 aStart 插入 b[bStart, bEnd)
 */

const DEFAULT_MAX_D = 2000;
const DEFAULT_MAX_OPERATIONS = 20000000;
const MAX_DEPTH = 200;
const ANCHOR_MIN_SIZE = 16;

export function diffIds(a, b, options = {}) {
  const budget = {
    maxD: options.maxD ?? DEFAULT_MAX_D,
    maxOperations: options.maxOperations ?? DEFAULT_MAX_OPERATIONS,
    operations: 0,
    approximate: false
  };
  const ops = [];
  diffRange(a, b, 0, a.length, 0, b.length, ops, budget, 0);
  return { ops: normalizeOps(ops), approximate: budget.approximate };
}

function pushReplace(out, a0, a1, b0, b1) {
  if (a0 < a1) out.push({ type: 'del', aStart: a0, aEnd: a1, bStart: b0, bEnd: b0 });
  if (b0 < b1) out.push({ type: 'ins', aStart: a1, aEnd: a1, bStart: b0, bEnd: b1 });
}

function diffRange(a, b, a0, a1, b0, b1, out, budget, depth) {
  let prefix = 0;
  while (a0 + prefix < a1 && b0 + prefix < b1 && a[a0 + prefix] === b[b0 + prefix]) prefix += 1;
  if (prefix > 0) {
    out.push({ type: 'equal', aStart: a0, aEnd: a0 + prefix, bStart: b0, bEnd: b0 + prefix });
    a0 += prefix;
    b0 += prefix;
  }

  let suffix = 0;
  while (a1 - suffix > a0 && b1 - suffix > b0 && a[a1 - 1 - suffix] === b[b1 - 1 - suffix]) suffix += 1;
  if (suffix > 0) {
    a1 -= suffix;
    b1 -= suffix;
  }

  if (a0 === a1 && b0 === b1) {
    // 中间已无内容
  } else if (a0 === a1 || b0 === b1) {
    pushReplace(out, a0, a1, b0, b1);
  } else if (depth >= MAX_DEPTH) {
    pushReplace(out, a0, a1, b0, b1);
    budget.approximate = true;
  } else {
    const attempt = findSplit(a, b, a0, a1, b0, b1, budget);
    const split = attempt.split;
    if (split) {
      if ((split.a === a0 && split.b === b0) || (split.a === a1 && split.b === b1)) {
        // 分割点落在边界上，继续分治不会缩小范围
        pushReplace(out, a0, a1, b0, b1);
        budget.approximate = true;
      } else {
        diffRange(a, b, a0, split.a, b0, split.b, out, budget, depth + 1);
        diffRange(a, b, split.a, a1, split.b, b1, out, budget, depth + 1);
      }
    } else if (attempt.reason === 'none') {
      // 两侧没有公共子序列，整段替换就是最小差异
      pushReplace(out, a0, a1, b0, b1);
    } else {
      const anchors = a1 - a0 >= ANCHOR_MIN_SIZE && b1 - b0 >= ANCHOR_MIN_SIZE
        ? findAnchors(a, b, a0, a1, b0, b1, budget)
        : null;
      if (anchors && anchors.length > 0) {
        budget.approximate = true;
        let from = { a: a0, b: b0 };
        for (const anchor of anchors) {
          diffRange(a, b, from.a, anchor.a, from.b, anchor.b, out, budget, depth + 1);
          out.push({ type: 'equal', aStart: anchor.a, aEnd: anchor.a + 1, bStart: anchor.b, bEnd: anchor.b + 1 });
          from = { a: anchor.a + 1, b: anchor.b + 1 };
        }
        diffRange(a, b, from.a, a1, from.b, b1, out, budget, depth + 1);
      } else {
        pushReplace(out, a0, a1, b0, b1);
        budget.approximate = true;
      }
    }
  }

  if (suffix > 0) {
    out.push({ type: 'equal', aStart: a1, aEnd: a1 + suffix, bStart: b1, bEnd: b1 + suffix });
  }
}

/**
 * Myers 中间蛇：返回前向与反向搜索的相遇点 { a, b }（绝对下标）。
 * 搜索被 maxD 或预算打断时返回 { reason: 'budget' }；
 * 搜索完整结束仍未相遇说明没有公共子序列，返回 { reason: 'none' }。
 */
function findSplit(a, b, a0, a1, b0, b1, budget) {
  if (budget.operations > budget.maxOperations) return { reason: 'budget' };

  const n = a1 - a0;
  const m = b1 - b0;
  const maxD = (n + m + 1) >> 1;
  const limit = Math.min(maxD, budget.maxD);
  const vLength = 2 * maxD + 3;
  const vOffset = maxD + 1;
  const v1 = new Int32Array(vLength).fill(-1);
  const v2 = new Int32Array(vLength).fill(-1);
  v1[vOffset + 1] = 0;
  v2[vOffset + 1] = 0;
  const delta = n - m;
  const front = (delta & 1) !== 0;

  for (let d = 0; d <= limit; d += 1) {
    for (let k1 = -d; k1 <= d; k1 += 2) {
      const offset = vOffset + k1;
      let x1;
      if (k1 === -d || (k1 !== d && v1[offset - 1] < v1[offset + 1])) x1 = v1[offset + 1];
      else x1 = v1[offset - 1] + 1;
      let y1 = x1 - k1;
      while (x1 < n && y1 < m && a[a0 + x1] === b[b0 + y1]) {
        x1 += 1;
        y1 += 1;
        budget.operations += 1;
      }
      v1[offset] = x1;
      budget.operations += 1;
      if (x1 > n || y1 > m) continue;
      if (!front) continue;
      const k2Offset = vOffset + delta - k1;
      if (k2Offset < 0 || k2Offset >= vLength || v2[k2Offset] === -1) continue;
      const mirroredX2 = n - v2[k2Offset];
      if (x1 >= mirroredX2) return { split: { a: a0 + x1, b: b0 + y1 } };
    }

    for (let k2 = -d; k2 <= d; k2 += 2) {
      const offset = vOffset + k2;
      let x2;
      if (k2 === -d || (k2 !== d && v2[offset - 1] < v2[offset + 1])) x2 = v2[offset + 1];
      else x2 = v2[offset - 1] + 1;
      let y2 = x2 - k2;
      while (x2 < n && y2 < m && a[a1 - 1 - x2] === b[b1 - 1 - y2]) {
        x2 += 1;
        y2 += 1;
        budget.operations += 1;
      }
      v2[offset] = x2;
      budget.operations += 1;
      if (x2 > n || y2 > m) continue;
      if (front) continue;
      const k1Offset = vOffset + delta - k2;
      if (k1Offset < 0 || k1Offset >= vLength || v1[k1Offset] === -1) continue;
      const x1 = v1[k1Offset];
      const y1 = x1 - (delta - k2);
      const mirroredX2 = n - x2;
      if (x1 >= mirroredX2) return { split: { a: a0 + x1, b: b0 + y1 } };
    }

    if (budget.operations > budget.maxOperations) return { reason: 'budget' };
  }

  return { reason: limit < maxD ? 'budget' : 'none' };
}

/** 两侧各只出现一次的公共行，按最长递增子序列取单调锚点。 */
function findAnchors(a, b, a0, a1, b0, b1, budget) {
  const countA = new Map();
  const posA = new Map();
  for (let i = a0; i < a1; i += 1) {
    const id = a[i];
    countA.set(id, (countA.get(id) || 0) + 1);
    posA.set(id, i);
  }
  const countB = new Map();
  const posB = new Map();
  for (let j = b0; j < b1; j += 1) {
    const id = b[j];
    countB.set(id, (countB.get(id) || 0) + 1);
    posB.set(id, j);
  }
  const pairs = [];
  for (let i = a0; i < a1; i += 1) {
    const id = a[i];
    if (countA.get(id) !== 1 || countB.get(id) !== 1) continue;
    const j = posB.get(id);
    if (j === undefined) continue;
    pairs.push({ a: i, b: j });
  }
  budget.operations += (a1 - a0) + (b1 - b0);
  if (pairs.length === 0) return null;
  const chosen = longestIncreasingSubsequence(pairs.map((pair) => pair.b));
  return chosen.map((index) => pairs[index]);
}

/** 返回最长严格递增子序列在 values 中的下标。 */
function longestIncreasingSubsequence(values) {
  const tails = [];
  const prev = new Array(values.length).fill(-1);
  for (let i = 0; i < values.length; i += 1) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (values[tails[mid]] < values[i]) low = mid + 1;
      else high = mid;
    }
    if (low > 0) prev[i] = tails[low - 1];
    tails[low] = i;
  }
  const result = [];
  let cursor = tails.length > 0 ? tails[tails.length - 1] : -1;
  while (cursor !== -1) {
    result.push(cursor);
    cursor = prev[cursor];
  }
  return result.reverse();
}

/**
 * 合并相邻同类操作，并把「新增后紧跟删除」调换为「删除在前」，便于后续配对。
 * 调换后可能与更前面的同类操作相连，因此反复扫描直到不再变化。
 */
function normalizeOps(ops) {
  let out = [];
  for (const op of ops) {
    if (op.aStart === op.aEnd && op.bStart === op.bEnd) continue;
    out.push({ ...op });
  }

  let changed = true;
  while (changed) {
    changed = false;
    const next = [];
    for (const op of out) {
      const last = next[next.length - 1];
      if (last && last.type === op.type && last.aEnd === op.aStart && last.bEnd === op.bStart) {
        last.aEnd = op.aEnd;
        last.bEnd = op.bEnd;
        changed = true;
        continue;
      }
      if (last && last.type === 'ins' && op.type === 'del' && last.aEnd === op.aStart && last.bEnd === op.bStart) {
        next[next.length - 1] = { type: 'del', aStart: op.aStart, aEnd: op.aEnd, bStart: last.bStart, bEnd: last.bStart };
        next.push({ type: 'ins', aStart: op.aEnd, aEnd: op.aEnd, bStart: last.bStart, bEnd: last.bEnd });
        changed = true;
        continue;
      }
      next.push(op);
    }
    out = next;
  }
  return out;
}
