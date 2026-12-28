import test from 'node:test';
import assert from 'node:assert/strict';
import { literalMatches } from '../src/renderer/core/text-search.js';

test('literal search escapes regex punctuation and preserves spaces', () => {
  assert.deepEqual(literalMatches('a.b axb A.B', 'a.b'), [{ start: 0, end: 3 }, { start: 8, end: 11 }]);
  assert.deepEqual(literalMatches(' a  a ', ' a '), [{ start: 0, end: 3 }, { start: 3, end: 6 }]);
  assert.deepEqual(literalMatches('[]{}()+*?^$|\\', '[]{}()+*?^$|\\'), [{ start: 0, end: 13 }]);
});
test('unicode matching keeps original UTF16 offsets', () => {
  assert.deepEqual(literalMatches('😀中文 İi', '中文'), [{ start: 2, end: 4 }]);
  assert.deepEqual(literalMatches('İia', 'a'), [{ start: 2, end: 3 }]);
});
test('empty queries and result limits are bounded', () => {
  assert.deepEqual(literalMatches('abc', ''), []);
  assert.deepEqual(literalMatches('aaa', 'a', 0), []);
  assert.equal(literalMatches('a'.repeat(20000), 'a').length, 10000);
});
