import test from 'node:test';
import assert from 'node:assert/strict';
import { bumpVersion, compareVersions, formatVersion, parseVersion } from '../scripts/lib/version.mjs';

test('版本解析与格式化', () => {
  assert.deepEqual(parseVersion('1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: '' });
  assert.deepEqual(parseVersion('v2.0.1-beta.1'), { major: 2, minor: 0, patch: 1, prerelease: 'beta.1' });
  assert.equal(formatVersion({ major: 1, minor: 2, patch: 3, prerelease: '' }), '1.2.3');
  assert.equal(formatVersion({ major: 1, minor: 2, patch: 3, prerelease: 'rc.1' }), '1.2.3-rc.1');
});

test('版本递增', () => {
  assert.equal(bumpVersion('1.2.3', 'patch'), '1.2.4');
  assert.equal(bumpVersion('1.2.3', 'minor'), '1.3.0');
  assert.equal(bumpVersion('1.2.3', 'major'), '2.0.0');
  assert.equal(bumpVersion('1.2.3-beta.1', 'patch'), '1.2.4');
  assert.equal(bumpVersion('1.2.3', '2.0.0'), '2.0.0');
  assert.equal(bumpVersion('1.2.3', 'v3.4.5'), '3.4.5');
});

test('非法版本被拒绝', () => {
  assert.throws(() => parseVersion('1.2'), /版本号不合法/);
  assert.throws(() => parseVersion('abc'), /版本号不合法/);
  assert.throws(() => bumpVersion('1.0.0', 'banana'), /版本号不合法/);
});

test('版本比较', () => {
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0-beta'), 1);
});
