import test from 'node:test';
import assert from 'node:assert/strict';
import { clearParameterSession, getParameterSession, saveHeaderSession, saveQuerySession } from '../src/renderer/tools/jos-tester/session.js';

test('请求头仅保存在当前进程内且跨接口共享；Query 在不同接口间隔离', () => {
  clearParameterSession();
  saveHeaderSession([{ kind: 'custom', key: 'X-Session', value: 'memory-only', enabled: true }], 'auto');
  saveQuerySession('listCarriers', [{ key: 'scopeSet', value: 'carrier', enabled: true }]);
  saveQuerySession('listPrintTemplates', [{ key: 'scopeSet', value: 'print', enabled: true }]);

  const snapshot = getParameterSession();
  assert.equal(snapshot.headers[0].value, 'memory-only');
  assert.equal(snapshot.timestampMode, 'auto');
  assert.equal(snapshot.queriesByApi.listCarriers[0].value, 'carrier');
  assert.equal(snapshot.queriesByApi.listPrintTemplates[0].value, 'print');
  assert.notEqual(snapshot.queriesByApi.listCarriers, snapshot.queriesByApi.listPrintTemplates);

  snapshot.headers[0].value = 'mutated-copy';
  snapshot.queriesByApi.listCarriers[0].value = 'mutated-copy';
  assert.equal(getParameterSession().headers[0].value, 'memory-only');
  assert.equal(getParameterSession().queriesByApi.listCarriers[0].value, 'carrier');
  clearParameterSession();
});
