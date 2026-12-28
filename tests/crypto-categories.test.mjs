import test from 'node:test';
import assert from 'node:assert/strict';
import { ALGORITHMS } from '../src/shared/crypto/catalog.js';
import { CRYPTO_CATEGORIES, categoryMatches, matchesAlgorithmSearch } from '../src/shared/crypto/categories.js';

test('加密和解密的每个算法至少属于一个分类', () => {
  for (const algorithm of ALGORITHMS) {
    assert.ok(CRYPTO_CATEGORIES[algorithm.page].some(category => categoryMatches(algorithm, category)), algorithm.id);
  }
});
test('HMAC 分类完整且搜索跨分类支持常见名称写法', () => {
  assert.equal(ALGORITHMS.filter(a => a.page === 'encrypt' && categoryMatches(a, 'HMAC')).length, 17);
  const matches = ALGORITHMS.filter(a => a.page === 'encrypt' && matchesAlgorithmSearch(a, 'SHA-256'));
  assert.ok(matches.some(a => a.id === 'sha256'));
  assert.ok(matches.some(a => a.id === 'hmac-sha256'));
  assert.ok(ALGORITHMS.some(a => a.id === 'sha256' && matchesAlgorithmSearch(a, 'sha256')));
});
test('国密算法可通过所属功能分类找到', () => {
  const sm4 = ALGORITHMS.find(a => a.id === 'sm4-encrypt');
  assert.ok(categoryMatches(sm4, '国密'));
  assert.ok(categoryMatches(sm4, '对称'));
});
