import test from 'node:test';
import assert from 'node:assert/strict';
import { inlineSegments } from '../src/shared/diff/inline.js';

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function join(segments) {
  return segments.map((segment) => segment.text).join('');
}

function randomString(random, length, alphabet) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += alphabet[Math.floor(random() * alphabet.length)];
  return out;
}

test('完全相同的行：只有一段 equal', () => {
  const result = inlineSegments('abcdef', 'abcdef');
  assert.deepEqual(result.left, [{ type: 'equal', text: 'abcdef' }]);
  assert.deepEqual(result.right, [{ type: 'equal', text: 'abcdef' }]);
});

test('只高亮中间真正不同的部分', () => {
  const result = inlineSegments('abcdef', 'abXdef');
  assert.deepEqual(result.left, [
    { type: 'equal', text: 'ab' },
    { type: 'del', text: 'c' },
    { type: 'equal', text: 'def' }
  ]);
  assert.deepEqual(result.right, [
    { type: 'equal', text: 'ab' },
    { type: 'ins', text: 'X' },
    { type: 'equal', text: 'def' }
  ]);
});

test('纯新增与纯删除', () => {
  const inserted = inlineSegments('abc', 'abXc');
  assert.deepEqual(inserted.left, [{ type: 'equal', text: 'abc' }]);
  assert.deepEqual(inserted.right, [
    { type: 'equal', text: 'ab' },
    { type: 'ins', text: 'X' },
    { type: 'equal', text: 'c' }
  ]);
  const removed = inlineSegments('abXc', 'abc');
  assert.deepEqual(removed.left, [
    { type: 'equal', text: 'ab' },
    { type: 'del', text: 'X' },
    { type: 'equal', text: 'c' }
  ]);
  assert.deepEqual(removed.right, [{ type: 'equal', text: 'abc' }]);
});

test('空行与空串', () => {
  assert.equal(join(inlineSegments('', '').left), '');
  assert.equal(join(inlineSegments('', '').right), '');
  const one = inlineSegments('', 'abc');
  assert.equal(join(one.left), '');
  assert.equal(join(one.right), 'abc');
});

test('超过长度上限：只标出前后缀之间的整段差异', () => {
  const result = inlineSegments('aaaaaaaaaaX', 'aaaaaaaaaaY', { limit: 4 });
  assert.deepEqual(result.left, [
    { type: 'equal', text: 'aaaaaaaaaa' },
    { type: 'del', text: 'X' }
  ]);
  assert.deepEqual(result.right, [
    { type: 'equal', text: 'aaaaaaaaaa' },
    { type: 'ins', text: 'Y' }
  ]);
});

test('片段不产生空文本，相同类型的相邻片段被合并', () => {
  const random = makeRandom(8086);
  const alphabet = 'abc';
  for (let round = 0; round < 300; round += 1) {
    const left = randomString(random, Math.floor(random() * 24), alphabet);
    const right = randomString(random, Math.floor(random() * 24), alphabet);
    const result = inlineSegments(left, right);
    for (const side of ['left', 'right']) {
      for (const segment of result[side]) {
        assert.notEqual(segment.text, '', '第 ' + round + ' 轮出现空片段');
      }
      for (let i = 1; i < result[side].length; i += 1) {
        assert.notEqual(result[side][i].type, result[side][i - 1].type, '第 ' + round + ' 轮出现相邻同类片段');
      }
    }
  }
});

test('两侧片段拼接后必须等于各自原文', () => {
  const random = makeRandom(1357);
  const alphabet = 'abcdefg ';
  for (let round = 0; round < 400; round += 1) {
    const left = randomString(random, Math.floor(random() * 40), alphabet);
    const right = randomString(random, Math.floor(random() * 40), alphabet);
    const result = inlineSegments(left, right);
    assert.equal(join(result.left), left, '左侧还原失败');
    assert.equal(join(result.right), right, '右侧还原失败');
  }
});

test('中文按字符比较，公共前缀不参与高亮', () => {
  const result = inlineSegments('订单号：12345', '订单号：12399');
  assert.deepEqual(result.left, [
    { type: 'equal', text: '订单号：123' },
    { type: 'del', text: '45' }
  ]);
  assert.deepEqual(result.right, [
    { type: 'equal', text: '订单号：123' },
    { type: 'ins', text: '99' }
  ]);
  assert.equal(join(result.left), '订单号：12345');
  assert.equal(join(result.right), '订单号：12399');
});

test('超长行不抛错，且仍能还原原文', () => {
  const left = 'x'.repeat(5000) + 'A' + 'y'.repeat(5000);
  const right = 'x'.repeat(5000) + 'B' + 'y'.repeat(5000);
  const result = inlineSegments(left, right);
  assert.equal(join(result.left), left);
  assert.equal(join(result.right), right);
});
