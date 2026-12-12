import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultHeaderRows } from '../src/renderer/tools/jos-tester/request-parameters.js';
import { jdSpApiPlatform } from '../src/platforms/jd-sp-api/renderer/manifest.js';

test('默认请求头按 JSON 配置顺序生成，Accept 隐藏且 Secret 默认忽略发送', () => {
  const rows = createDefaultHeaderRows({
    token: 'token', appKey: 'key', secret: 'secret', identity: 'vender', timestamp: '1700000000000',
    parameterConfig: jdSpApiPlatform.parameterConfig
  });
  assert.deepEqual(rows.map(({ kind }) => kind), [
    'token', 'appKey', 'josContentType', 'identity', 'signMethod', 'timestamp', 'sign', 'secret', 'accept'
  ]);
  assert.equal(rows.find(({ kind }) => kind === 'secret').enabled, false);
  assert.equal(rows.find(({ kind }) => kind === 'secret').value, 'secret');
  assert.equal(rows.find(({ kind }) => kind === 'secret').deletable, false);
  assert.equal(rows.find(({ kind }) => kind === 'token').value, 'token');
  assert.equal(rows.find(({ kind }) => kind === 'timestamp').controlType, 'timestamp13');
  assert.equal(rows.find(({ kind }) => kind === 'timestamp').automatic, true);
  assert.equal(rows.find(({ kind }) => kind === 'sign').isSignatureField, true);
  assert.equal(rows.find(({ kind }) => kind === 'accept').visible, false);
  assert.equal(rows.find(({ kind }) => kind === 'accept').signable, false);
});

test('系统请求头不因会话行序变化，用户自定义头追加在系统头之后', () => {
  const rows = createDefaultHeaderRows({
    token: 'new-token', appKey: 'app', secret: 'sec', identity: 'supplier', timestamp: '1700000000001',
    parameterConfig: jdSpApiPlatform.parameterConfig,
    savedRows: [
      { id: 'custom-1', kind: 'custom', key: 'X-Extra', value: 'value', enabled: false },
      { id: 'system-secret', kind: 'secret', enabled: true },
      { id: 'system-token', kind: 'token', enabled: false }
    ]
  });
  assert.equal(rows.at(-1).kind, 'custom');
  assert.equal(rows.at(-1).key, 'X-Extra');
  assert.equal(rows.at(-1).value, 'value');
  assert.equal(rows.at(-1).enabled, false);
  assert.equal(rows.find(({ kind }) => kind === 'secret').enabled, true);
  assert.equal(rows.find(({ kind }) => kind === 'token').enabled, true, '必需凭证行不能被忽略');
  assert.equal(rows.find(({ kind }) => kind === 'appKey').value, 'app');
  assert.ok(rows.some(({ kind }) => kind === 'timestamp'));
  assert.ok(rows.some(({ kind }) => kind === 'identity'));
  assert.ok(rows.some(({ kind }) => kind === 'sign'));
});
