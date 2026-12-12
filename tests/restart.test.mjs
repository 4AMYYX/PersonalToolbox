import test from 'node:test';
import assert from 'node:assert/strict';
import { requestApplicationRestart } from '../src/main/restart.js';

test('客户端重启先安排 Electron relaunch，再优雅退出当前进程', () => {
  const calls = [];
  let exitCallback;
  const app = {
    relaunch() { calls.push('relaunch'); },
    quit() { calls.push('quit'); }
  };
  const result = requestApplicationRestart(app, (callback) => {
    calls.push('schedule-exit');
    exitCallback = callback;
  });

  assert.deepEqual(result, { restarting: true });
  assert.deepEqual(calls, ['relaunch', 'schedule-exit']);
  exitCallback();
  assert.deepEqual(calls, ['relaunch', 'schedule-exit', 'quit']);
});
