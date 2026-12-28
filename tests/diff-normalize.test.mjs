import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareKey,
  detectEol,
  encodeLines,
  hasTrailingNewline,
  isBlankLine,
  joinLines,
  normalizeEol,
  splitLines
} from '../src/shared/diff/normalize.js';

test('行尾统一：CRLF 与单独的 CR 都变成 LF', () => {
  assert.equal(normalizeEol('a\r\nb\rc\n'), 'a\nb\nc\n');
  assert.equal(normalizeEol('a\nb'), 'a\nb');
  assert.equal(normalizeEol(null), '');
  assert.equal(normalizeEol(undefined), '');
});

test('拆行：末尾单个换行不产生空行，多一个换行才多一个空行', () => {
  assert.deepEqual(splitLines(''), []);
  assert.deepEqual(splitLines(null), []);
  assert.deepEqual(splitLines('a'), ['a']);
  assert.deepEqual(splitLines('a\n'), ['a']);
  assert.deepEqual(splitLines('a\n\n'), ['a', '']);
  assert.deepEqual(splitLines('\n'), ['']);
  assert.deepEqual(splitLines('a\r\nb\r\n'), ['a', 'b']);
  assert.deepEqual(splitLines('a\rb'), ['a', 'b']);
});

test('换行符探测：出现 CRLF 记为 CRLF，单独的 CR 不算', () => {
  assert.equal(detectEol('a\r\nb'), '\r\n');
  assert.equal(detectEol('a\nb'), '\n');
  assert.equal(detectEol('a\rb'), '\n');
  assert.equal(detectEol(''), '\n');
  assert.equal(detectEol(null), '\n');
});

test('末尾换行判定', () => {
  assert.equal(hasTrailingNewline('a\n'), true);
  assert.equal(hasTrailingNewline('a\r\n'), true);
  assert.equal(hasTrailingNewline('a\r'), true);
  assert.equal(hasTrailingNewline('a'), false);
  assert.equal(hasTrailingNewline(''), false);
});

test('空行判定：只含空白也算空行', () => {
  assert.equal(isBlankLine(''), true);
  assert.equal(isBlankLine('   '), true);
  assert.equal(isBlankLine('\t '), true);
  assert.equal(isBlankLine(' a '), false);
  assert.equal(isBlankLine(null), true);
});

test('比较键：只影响差异判定，行首空白与中间空白不动', () => {
  assert.equal(compareKey('Ab  '), 'Ab  ');
  assert.equal(compareKey('Ab  ', { ignoreCase: true }), 'ab  ');
  assert.equal(compareKey('Ab  ', { ignoreTrailingSpace: true }), 'Ab');
  assert.equal(compareKey('Ab  ', { ignoreCase: true, ignoreTrailingSpace: true }), 'ab');
  assert.equal(compareKey('  a  b  ', { ignoreTrailingSpace: true }), '  a  b');
  assert.equal(compareKey('a\t', { ignoreTrailingSpace: true }), 'a');
});

test('行编码：相同比较键得到相同 id，id 从 0 连续分配', () => {
  const { leftIds, rightIds } = encodeLines(['a', 'b', 'a'], ['b', 'c']);
  assert.deepEqual(Array.from(leftIds), [0, 1, 0]);
  assert.deepEqual(Array.from(rightIds), [1, 2]);
  assert.equal(leftIds instanceof Int32Array, true);
  const empty = encodeLines([], []);
  assert.equal(empty.leftIds.length, 0);
  assert.equal(empty.rightIds.length, 0);
});

test('还原：保留原文换行符与末尾换行', () => {
  assert.equal(joinLines(['a', 'b']), 'a\nb');
  assert.equal(joinLines(['a', 'b'], { eol: '\r\n' }), 'a\r\nb');
  assert.equal(joinLines(['a', 'b'], { trailingNewline: true }), 'a\nb\n');
  assert.equal(joinLines(['a', 'b'], { eol: '\r\n', trailingNewline: true }), 'a\r\nb\r\n');
  assert.equal(joinLines(['a'], { trailingNewline: true }), 'a\n');
  assert.equal(joinLines([], { trailingNewline: true }), '');
  assert.equal(joinLines(['']), '');
});

test('拆行再还原得到原文（不含单独的 CR）', () => {
  for (const text of ['', 'a', 'a\n', 'a\n\n', 'a\r\nb', 'a\r\nb\r\n', '\n\n', 'x\ny\nz']) {
    const lines = splitLines(text);
    assert.equal(
      joinLines(lines, { eol: detectEol(text), trailingNewline: hasTrailingNewline(text) }),
      text,
      JSON.stringify(text)
    );
  }
});
