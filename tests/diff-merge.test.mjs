import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAll, applyHunk, compareTexts, joinLines, splitLines } from '../src/shared/diff/index.js';

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa'];

function randomText(random, maxLines) {
  const count = Math.floor(random() * (maxLines + 1));
  const lines = [];
  for (let i = 0; i < count; i += 1) lines.push(WORDS[Math.floor(random() * WORDS.length)]);
  return lines.join('\n');
}

test('单块修改：两侧互相覆盖', () => {
  const left = 'a\nb\nc';
  const right = 'a\nB\nc';
  const result = compareTexts(left, right);
  const hunk = result.hunks[0];
  assert.deepEqual(applyHunk('right', result.right.lines, result.left.lines, hunk), ['a', 'b', 'c']);
  assert.deepEqual(applyHunk('left', result.left.lines, result.right.lines, hunk), ['a', 'B', 'c']);
});

test('新增块：用左侧覆盖右侧等于删掉新增行', () => {
  const result = compareTexts('a\nc', 'a\nb\nc');
  const hunk = result.hunks[0];
  assert.equal(hunk.type, 'add');
  assert.deepEqual(applyHunk('right', result.right.lines, result.left.lines, hunk), ['a', 'c']);
});

test('删除块：用左侧覆盖右侧等于补回被删行', () => {
  const result = compareTexts('a\nb\nc', 'a\nc');
  const hunk = result.hunks[0];
  assert.equal(hunk.type, 'del');
  assert.deepEqual(applyHunk('right', result.right.lines, result.left.lines, hunk), ['a', 'b', 'c']);
});

test('首尾块：区间贴边也能正确合并', () => {
  const head = compareTexts('x\na\nb', 'y\na\nb');
  assert.deepEqual(applyHunk('right', head.right.lines, head.left.lines, head.hunks[0]), ['x', 'a', 'b']);
  const tail = compareTexts('a\nb\nx', 'a\nb\ny');
  assert.deepEqual(applyHunk('right', tail.right.lines, tail.left.lines, tail.hunks[0]), ['a', 'b', 'x']);
});

test('合并不改动入参数组', () => {
  const result = compareTexts('a\nb\nc', 'a\nB\nc');
  const leftBefore = Array.from(result.left.lines);
  const rightBefore = Array.from(result.right.lines);
  applyHunk('right', result.right.lines, result.left.lines, result.hunks[0]);
  applyHunk('left', result.left.lines, result.right.lines, result.hunks[0]);
  assert.deepEqual(Array.from(result.left.lines), leftBefore);
  assert.deepEqual(Array.from(result.right.lines), rightBefore);
});

test('非法合并目标与越界区间抛错', () => {
  const result = compareTexts('a\nb\nc', 'a\nB\nc');
  const hunk = result.hunks[0];
  assert.throws(() => applyHunk('middle', result.right.lines, result.left.lines, hunk), /合并目标/);
  assert.throws(() => applyAll('middle', result.left.lines, result.right.lines, result.hunks), /合并目标/);
  assert.throws(() => applyHunk('right', result.right.lines, result.left.lines, { leftStart: 0, leftEnd: 9, rightStart: 0, rightEnd: 1 }), /区间/);
  assert.throws(() => applyHunk('right', result.right.lines, result.left.lines, { leftStart: 2, leftEnd: 1, rightStart: 0, rightEnd: 1 }), /区间/);
  assert.throws(() => applyHunk('right', result.right.lines, result.left.lines, { leftStart: -1, leftEnd: 1, rightStart: 0, rightEnd: 1 }), /区间/);
});

test('批量合并后目标侧与来源侧完全一致', () => {
  const random = makeRandom(2468);
  for (let round = 0; round < 300; round += 1) {
    const left = randomText(random, 14);
    const right = randomText(random, 14);
    const result = compareTexts(left, right);
    assert.deepEqual(applyAll('right', result.left.lines, result.right.lines, result.hunks), Array.from(result.left.lines), '第 ' + round + ' 轮右侧未对齐');
    assert.deepEqual(applyAll('left', result.left.lines, result.right.lines, result.hunks), Array.from(result.right.lines), '第 ' + round + ' 轮左侧未对齐');
  }
});

test('批量合并后再次对比没有任何差异', () => {
  const random = makeRandom(97531);
  for (let round = 0; round < 200; round += 1) {
    const left = randomText(random, 14);
    const right = randomText(random, 14);
    const result = compareTexts(left, right);
    const merged = joinLines(applyAll('right', result.left.lines, result.right.lines, result.hunks), {
      eol: result.left.eol,
      trailingNewline: result.left.trailingNewline
    });
    assert.equal(compareTexts(left, merged).stats.total, 0, '第 ' + round + ' 轮合并后仍有差异');
  }
});

test('批量合并不改动入参数组', () => {
  const result = compareTexts('a\nb\nc\nd', 'a\nB\nc\nD');
  const leftBefore = Array.from(result.left.lines);
  const rightBefore = Array.from(result.right.lines);
  applyAll('right', result.left.lines, result.right.lines, result.hunks);
  applyAll('left', result.left.lines, result.right.lines, result.hunks);
  assert.deepEqual(Array.from(result.left.lines), leftBefore);
  assert.deepEqual(Array.from(result.right.lines), rightBefore);
});

test('从后往前逐块合并与批量合并结果一致', () => {
  const random = makeRandom(1122);
  for (let round = 0; round < 150; round += 1) {
    const left = randomText(random, 14);
    const right = randomText(random, 14);
    const result = compareTexts(left, right);
    let lines = Array.from(result.right.lines);
    const ordered = result.hunks.slice().sort((x, y) => y.rightStart - x.rightStart);
    for (const hunk of ordered) {
      lines = applyHunk('right', lines, result.left.lines, hunk);
    }
    assert.deepEqual(lines, applyAll('right', result.left.lines, result.right.lines, result.hunks), '第 ' + round + ' 轮逐块结果不一致');
  }
});

test('没有差异块时批量合并原样返回', () => {
  const result = compareTexts('a\nb', 'a\nb');
  assert.deepEqual(applyAll('right', result.left.lines, result.right.lines, result.hunks), ['a', 'b']);
  assert.deepEqual(applyAll('left', result.left.lines, result.right.lines, result.hunks), ['a', 'b']);
});

test('合并保留原文换行符与末尾换行', () => {
  const left = 'a\r\nb\r\nc\r\n';
  const right = 'a\nb\nC';
  const result = compareTexts(left, right);
  const merged = joinLines(applyAll('right', result.left.lines, result.right.lines, result.hunks), {
    eol: result.left.eol,
    trailingNewline: result.left.trailingNewline
  });
  assert.equal(merged, left);
});

test('合并后行数与 splitLines 一致', () => {
  const result = compareTexts('a\nb\nc', 'a\nX\nY\nc');
  const merged = applyAll('right', result.left.lines, result.right.lines, result.hunks);
  assert.deepEqual(merged, splitLines('a\nb\nc'));
});
