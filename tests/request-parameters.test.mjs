import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultHeaderRows } from '../src/renderer/tools/jos-tester/request-parameters.js';

test('默认请求头含固定系统行，App-Secret 默认忽略发送且 Sign 只读', () => {
  const rows = createDefaultHeaderRows({
    token: 'token', appKey: 'key', secret: 'secret', identity: 'vender', timestamp: '1700000000000'
  });
  assert.deepEqual(rows.map(({ kind }) => kind), [
    'token', 'appKey', 'timestamp', 'identity', 'secret', 'sign', 'signMethod'
  ]);
  assert.equal(rows.find(({ kind }) => kind === 'secret').enabled, false);
  assert.equal(rows.find(({ kind }) => kind === 'secret').value, 'secret');
  assert.equal(rows.find(({ kind }) => kind === 'sign').readOnly, true);
  assert.equal(rows.find(({ kind }) => kind === 'token').value, 'token');
});

test('恢复请求头偏好时保留排序、忽略状态和自定义行，并补齐必需系统行', () => {
  const rows = createDefaultHeaderRows({
    token: 'new-token', appKey: 'app', secret: 'sec', identity: 'supplier', timestamp: '1700000000001',
    savedRows: [
      { id: 'custom-1', kind: 'custom', key: 'X-Extra', value: 'value', enabled: false },
      { id: 'system-secret', kind: 'secret', enabled: true },
      { id: 'system-token', kind: 'token', enabled: false }
    ]
  });
  assert.deepEqual(rows.slice(0, 3).map(({ kind }) => kind), ['custom', 'secret', 'token']);
  assert.equal(rows[0].value, 'value');
  assert.equal(rows[0].enabled, false);
  assert.equal(rows[1].enabled, true);
  assert.equal(rows[2].enabled, true, '必需凭证行不能被忽略');
  assert.equal(rows.find(({ kind }) => kind === 'appKey').value, 'app');
  assert.ok(rows.some(({ kind }) => kind === 'timestamp'));
  assert.ok(rows.some(({ kind }) => kind === 'identity'));
  assert.ok(rows.some(({ kind }) => kind === 'sign'));
});
