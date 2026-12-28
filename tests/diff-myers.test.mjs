import test from 'node:test';
import assert from 'node:assert/strict';
import { diffIds } from '../src/shared/diff/myers.js';

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function randomIds(random, length, alphabet) {
  const out = new Int32Array(length);
  for (let i = 0; i < length; i += 1) out[i] = Math.floor(random() * alphabet);
  return out;
}

/** 按操作序列还原两侧，并校验操作首尾相接、覆盖全部元素。 */
function replay(ops, a, b) {
  const left = [];
  const right = [];
  let i = 0;
  let j = 0;
  for (const op of ops) {
    assert.equal(op.aStart, i, 'a 区间必须首尾相接');
    assert.equal(op.bStart, j, 'b 区间必须首尾相接');
    assert.ok(op.aEnd >= op.aStart && op.bEnd >= op.bStart);
    assert.ok(op.aEnd > op.aStart || op.bEnd > op.bStart, '不允许空操作');
    if (op.type === 'equal') {
      assert.equal(op.aEnd - op.aStart, op.bEnd - op.bStart);
      for (let t = 0; t < op.aEnd - op.aStart; t += 1) {
        assert.equal(a[op.aStart + t], b[op.bStart + t], 'equal 段两侧必须相同');
        left.push(a[op.aStart + t]);
        right.push(b[op.bStart + t]);
      }
    } else if (op.type === 'del') {
      assert.equal(op.bEnd, op.bStart);
      for (let t = op.aStart; t < op.aEnd; t += 1) left.push(a[t]);
    } else if (op.type === 'ins') {
      assert.equal(op.aEnd, op.aStart);
      for (let t = op.bStart; t < op.bEnd; t += 1) right.push(b[t]);
    } else {
      assert.fail('未知操作类型 ' + op.type);
    }
    i = op.aEnd;
    j = op.bEnd;
  }
  assert.equal(i, a.length, '必须覆盖左侧全部元素');
  assert.equal(j, b.length, '必须覆盖右侧全部元素');
  return { left, right };
}

/** 编辑距离：只统计删除与新增的行数，equal 段不计。 */
function editCost(ops) {
  let cost = 0;
  for (const op of ops) {
    if (op.type === 'del') cost += op.aEnd - op.aStart;
    else if (op.type === 'ins') cost += op.bEnd - op.bStart;
  }
  return cost;
}

function lcsLength(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

test('完全相同：只有一段 equal', () => {
  const a = Int32Array.from([1, 2, 3, 4]);
  const { ops, approximate } = diffIds(a, a);
  assert.equal(approximate, false);
  assert.deepEqual(ops, [{ type: 'equal', aStart: 0, aEnd: 4, bStart: 0, bEnd: 4 }]);
});

test('两侧都为空：没有任何操作', () => {
  const empty = new Int32Array(0);
  assert.deepEqual(diffIds(empty, empty).ops, []);
});

test('一侧为空：整段新增或整段删除', () => {
  const a = new Int32Array(0);
  const b = Int32Array.from([7, 8, 9]);
  assert.deepEqual(diffIds(a, b).ops, [{ type: 'ins', aStart: 0, aEnd: 0, bStart: 0, bEnd: 3 }]);
  assert.deepEqual(diffIds(b, a).ops, [{ type: 'del', aStart: 0, aEnd: 3, bStart: 0, bEnd: 0 }]);
});

test('公共前后缀被剥离，只在中间产生差异', () => {
  const a = Int32Array.from([1, 2, 3, 4, 5]);
  const b = Int32Array.from([1, 2, 9, 4, 5]);
  const { ops } = diffIds(a, b);
  assert.equal(editCost(ops), 2);
  assert.deepEqual(replay(ops, a, b).left, [1, 2, 3, 4, 5]);
  assert.deepEqual(replay(ops, a, b).right, [1, 2, 9, 4, 5]);
});

test('完全不同的两段：整段删除后整段新增', () => {
  const a = Int32Array.from([1, 2]);
  const b = Int32Array.from([8, 9, 10]);
  const { ops, approximate } = diffIds(a, b);
  assert.equal(approximate, false);
  assert.equal(editCost(ops), 5);
  assert.equal(ops[0].type, 'del');
  assert.equal(ops[1].type, 'ins');
});

test('随机小序列：操作覆盖两侧且编辑距离最小', () => {
  const random = makeRandom(20261228);
  for (let round = 0; round < 400; round += 1) {
    const a = randomIds(random, Math.floor(random() * 15), 4);
    const b = randomIds(random, Math.floor(random() * 15), 4);
    const { ops, approximate } = diffIds(a, b);
    replay(ops, a, b);
    if (approximate) continue;
    const expected = a.length + b.length - 2 * lcsLength(a, b);
    assert.equal(editCost(ops), expected, '第 ' + round + ' 轮编辑距离不是最小');
  }
});

test('中等规模随机序列：结果仍是最小差异', () => {
  const random = makeRandom(7);
  for (let round = 0; round < 12; round += 1) {
    const a = randomIds(random, 120, 6);
    const b = randomIds(random, 130, 6);
    const { ops, approximate } = diffIds(a, b);
    replay(ops, a, b);
    assert.equal(approximate, false, '第 ' + round + ' 轮不应退化为近似');
    assert.equal(editCost(ops), a.length + b.length - 2 * lcsLength(a, b));
  }
});

test('超出 maxD 时退化为近似，但操作仍完整覆盖两侧', () => {
  const a = Int32Array.from({ length: 120 }, (_, i) => i);
  const b = Int32Array.from({ length: 120 }, (_, i) => 119 - i);
  const { ops, approximate } = diffIds(a, b, { maxD: 2 });
  assert.equal(approximate, true);
  replay(ops, a, b);
});

test('超出全局预算时退化为近似，操作仍完整覆盖两侧', () => {
  const random = makeRandom(99);
  const a = randomIds(random, 300, 5);
  const b = randomIds(random, 300, 5);
  const { ops, approximate } = diffIds(a, b, { maxOperations: 500 });
  assert.equal(approximate, true);
  replay(ops, a, b);
});

test('近似模式下仍保留唯一公共行作为锚点', () => {
  const a = Int32Array.from({ length: 200 }, (_, i) => i);
  const b = Int32Array.from({ length: 200 }, (_, i) => (i < 100 ? 100 + i : i - 100));
  const { ops, approximate } = diffIds(a, b, { maxD: 1 });
  assert.equal(approximate, true);
  replay(ops, a, b);
  assert.ok(ops.some((op) => op.type === 'equal'), '应至少保留一处锚点');
});

test('操作序列不出现相邻同类操作（合并后）', () => {
  const random = makeRandom(4242);
  for (let round = 0; round < 200; round += 1) {
    const a = randomIds(random, 20, 3);
    const b = randomIds(random, 20, 3);
    const { ops } = diffIds(a, b);
    for (let i = 1; i < ops.length; i += 1) {
      assert.notEqual(ops[i].type, ops[i - 1].type, '第 ' + round + ' 轮出现相邻同类操作');
    }
  }
});
