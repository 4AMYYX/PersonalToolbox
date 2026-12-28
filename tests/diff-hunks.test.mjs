import test from 'node:test';
import assert from 'node:assert/strict';
import { compareTexts, splitLines } from '../src/shared/diff/index.js';

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'];

function randomText(random, maxLines) {
  const count = Math.floor(random() * (maxLines + 1));
  const lines = [];
  for (let i = 0; i < count; i += 1) lines.push(WORDS[Math.floor(random() * WORDS.length)]);
  return lines.join('\n');
}

function sideRows(rows, side) {
  const textKey = side + 'Text';
  const noKey = side + 'No';
  return rows.filter((row) => row[textKey] !== null);
}

/** 两侧原文必须能从展示行里原样还原，行号必须连续。 */
function assertReconstructable(result, left, right) {
  for (const side of ['left', 'right']) {
    const source = side === 'left' ? left : right;
    const rows = sideRows(result.rows, side);
    assert.deepEqual(rows.map((row) => row[side + 'Text']), splitLines(source), side + ' 原文被改动');
    assert.deepEqual(rows.map((row) => row[side + 'No']), rows.map((_, index) => index + 1), side + ' 行号不连续');
  }
}

function assertHunksConsistent(result) {
  for (let index = 0; index < result.hunks.length; index += 1) {
    const hunk = result.hunks[index];
    assert.equal(hunk.index, index);
    const slice = result.rows.slice(hunk.rowStart, hunk.rowEnd);
    assert.ok(slice.length > 0);
    assert.ok(slice.every((row) => row.hunk === index), '块内每一行都必须标注同一块');
    assert.equal(slice.filter((row) => row.leftText !== null).length, hunk.leftEnd - hunk.leftStart);
    assert.equal(slice.filter((row) => row.rightText !== null).length, hunk.rightEnd - hunk.rightStart);
    assert.ok(slice.every((row) => ['add', 'del', 'mod'].includes(row.type)));
  }
  for (let index = 1; index < result.hunks.length; index += 1) {
    const prev = result.hunks[index - 1];
    const current = result.hunks[index];
    assert.ok(current.leftStart >= prev.leftEnd, '块在左侧不得重叠');
    assert.ok(current.rightStart >= prev.rightEnd, '块在右侧不得重叠');
    assert.ok(current.rowStart >= prev.rowEnd, '块在展示行上不得重叠');
  }
}

test('修改：相邻的删除与新增配对成修改行', () => {
  const result = compareTexts('a\nb\nc', 'a\nB\nc');
  assert.deepEqual(result.rows.map((row) => row.type), ['equal', 'mod', 'equal']);
  assert.equal(result.rows[1].leftText, 'b');
  assert.equal(result.rows[1].rightText, 'B');
  assert.equal(result.rows[1].leftNo, 2);
  assert.equal(result.rows[1].rightNo, 2);
  assert.equal(result.hunks.length, 1);
  assert.equal(result.hunks[0].type, 'mod');
  assert.deepEqual(
    [result.hunks[0].leftStart, result.hunks[0].leftEnd, result.hunks[0].rightStart, result.hunks[0].rightEnd],
    [1, 2, 1, 2]
  );
  assert.equal(result.stats.total, 1);
  assert.equal(result.stats.modifiedLines, 1);
});

test('新增与删除：各成一个块，缺失的一侧补空行', () => {
  const added = compareTexts('a\nc', 'a\nb\nc');
  assert.deepEqual(added.rows.map((row) => row.type), ['equal', 'add', 'equal']);
  assert.equal(added.rows[1].leftText, null);
  assert.equal(added.rows[1].leftNo, null);
  assert.equal(added.rows[1].rightText, 'b');
  assert.equal(added.hunks[0].type, 'add');
  assert.equal(added.stats.addedLines, 1);

  const removed = compareTexts('a\nb\nc', 'a\nc');
  assert.deepEqual(removed.rows.map((row) => row.type), ['equal', 'del', 'equal']);
  assert.equal(removed.rows[1].rightText, null);
  assert.equal(removed.rows[1].rightNo, null);
  assert.equal(removed.hunks[0].type, 'del');
  assert.equal(removed.stats.deletedLines, 1);
});

test('混合块：修改后还有多余新增', () => {
  const result = compareTexts('a\nb', 'a\nX\nY');
  assert.deepEqual(result.rows.map((row) => row.type), ['equal', 'mod', 'add']);
  assert.equal(result.hunks.length, 1);
  assert.equal(result.hunks[0].type, 'mixed');
  assert.deepEqual(result.hunks[0].counts, { add: 1, del: 0, mod: 1 });
  assert.equal(result.stats.mixed, 1);
  assert.equal(result.stats.modifiedLines, 1);
  assert.equal(result.stats.addedLines, 1);
});

test('多块：中间夹着相同行时不会并成一块', () => {
  const result = compareTexts('a\nb\nc\nd', 'a\nB\nc\nD');
  assert.equal(result.hunks.length, 2);
  assert.equal(result.stats.total, 2);
  assert.equal(result.stats.modifiedLines, 2);
  assertReconstructable(result, 'a\nb\nc\nd', 'a\nB\nc\nD');
  assertHunksConsistent(result);
});

test('两侧都为空或一侧为空', () => {
  const both = compareTexts('', '');
  assert.deepEqual(both.rows, []);
  assert.deepEqual(both.hunks, []);
  assert.equal(both.stats.total, 0);

  const onlyRight = compareTexts('', 'a\nb');
  assert.deepEqual(onlyRight.rows.map((row) => row.type), ['add', 'add']);
  assert.equal(onlyRight.hunks[0].type, 'add');
  assert.deepEqual([onlyRight.hunks[0].leftStart, onlyRight.hunks[0].leftEnd], [0, 0]);

  const onlyLeft = compareTexts('a\nb', '');
  assert.deepEqual(onlyLeft.rows.map((row) => row.type), ['del', 'del']);
  assert.equal(onlyLeft.hunks[0].type, 'del');
  assert.deepEqual([onlyLeft.hunks[0].rightStart, onlyLeft.hunks[0].rightEnd], [0, 0]);
});

test('内容完全相同：没有任何差异块', () => {
  const result = compareTexts('a\nb\nc', 'a\nb\nc');
  assert.equal(result.hunks.length, 0);
  assert.ok(result.rows.every((row) => row.type === 'equal' && row.hunk === null));
  assert.equal(result.stats.addedLines + result.stats.deletedLines + result.stats.modifiedLines, 0);
});

test('忽略大小写：差异消失，但展示的仍是原文', () => {
  const strict = compareTexts('Abc\ndef', 'abc\nDEF');
  assert.equal(strict.hunks.length, 1);
  assert.equal(strict.stats.modifiedLines, 2);
  const loose = compareTexts('Abc\ndef', 'abc\nDEF', { ignoreCase: true });
  assert.equal(loose.hunks.length, 0);
  assert.equal(loose.rows[0].leftText, 'Abc');
  assert.equal(loose.rows[0].rightText, 'abc');
  assertReconstructable(loose, 'Abc\ndef', 'abc\nDEF');
});

test('忽略行尾空白：只忽略行尾，行首空白仍算差异', () => {
  const loose = compareTexts('a  \nb\t', 'a\nb', { ignoreTrailingSpace: true });
  assert.equal(loose.hunks.length, 0);
  assert.equal(loose.rows[0].leftText, 'a  ');
  const leading = compareTexts('  a\nb', 'a\nb', { ignoreTrailingSpace: true });
  assert.equal(leading.hunks.length, 1);
});

test('忽略空行：空行只展示不比较，原文不被删除', () => {
  const strict = compareTexts('a\n\nb', 'a\nb');
  assert.equal(strict.hunks.length, 1);
  const loose = compareTexts('a\n\nb', 'a\nb', { ignoreBlankLines: true });
  assert.equal(loose.hunks.length, 0);
  assert.ok(loose.rows.some((row) => row.type === 'ignored'));
  assertReconstructable(loose, 'a\n\nb', 'a\nb');
  const ignored = loose.rows.filter((row) => row.type === 'ignored');
  assert.equal(ignored.length, 1);
  assert.equal(ignored[0].leftText, '');
  assert.equal(ignored[0].hunk, null);
});

test('忽略空行：被忽略的行会把差异块切开', () => {
  const result = compareTexts('a\n\nB\nc', 'a\nX\nc', { ignoreBlankLines: true });
  assertReconstructable(result, 'a\n\nB\nc', 'a\nX\nc');
  assertHunksConsistent(result);
  assert.ok(result.rows.some((row) => row.type === 'ignored'));
});

test('忽略选项不改动原文：随机文本可完整还原且块结构自洽', () => {
  const random = makeRandom(31337);
  for (let round = 0; round < 200; round += 1) {
    const left = randomText(random, 12);
    const right = randomText(random, 12);
    for (const options of [{}, { ignoreCase: true }, { ignoreTrailingSpace: true }, { ignoreBlankLines: true }, { ignoreCase: true, ignoreTrailingSpace: true, ignoreBlankLines: true }]) {
      const result = compareTexts(left, right, options);
      assertReconstructable(result, left, right);
      assertHunksConsistent(result);
      const counted = result.rows.filter((row) => ['add', 'del', 'mod'].includes(row.type)).length;
      assert.equal(counted, result.stats.addedLines + result.stats.deletedLines + result.stats.modifiedLines);
    }
  }
});

test('忽略选项只会减少差异，不会凭空增加', () => {
  const random = makeRandom(555);
  for (let round = 0; round < 100; round += 1) {
    const left = randomText(random, 10);
    const right = randomText(random, 10);
    const strict = compareTexts(left, right).stats.total;
    const loose = compareTexts(left, right, { ignoreCase: true, ignoreTrailingSpace: true }).stats.total;
    assert.ok(loose <= strict, '第 ' + round + ' 轮忽略后差异反而变多');
  }
});

test('换行符不同的同一段文本没有差异', () => {
  const result = compareTexts('a\r\nb\r\nc', 'a\nb\nc');
  assert.equal(result.hunks.length, 0);
  assert.equal(result.eolNormalized, true);
  assert.equal(result.left.eol, '\r\n');
  assert.equal(result.right.eol, '\n');
});
