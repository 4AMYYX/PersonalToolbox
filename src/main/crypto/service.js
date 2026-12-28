import { Worker } from 'node:worker_threads';
import { ipcMain } from 'electron';
import { environmentResolver, resolveCryptoPayload } from '../environment/service.js';

const active = new Map();
export function registerCryptoIpc() {
  ipcMain.handle('crypto:run', async (event, action, payload) => {
    if (!['run', 'keys'].includes(action) || !payload || typeof payload !== 'object') throw new Error('计算请求无效');
    if (action === 'run' && (typeof payload.input !== 'string' || Buffer.byteLength(payload.input) > 4 * 1024 * 1024 ||
      !Array.isArray(payload.steps) || payload.steps.length > 30 ||
      Buffer.byteLength(JSON.stringify(payload.steps)) > 1024 * 1024)) throw new Error('输入或参数超过允许范围');
    const sender = event.sender;
    if (!sender.getURL().startsWith('app://bundle/')) throw new Error('请求来源无效');
    if (action === 'run') {
      const { resolve } = await environmentResolver();
      payload = resolveCryptoPayload(payload, resolve);
    }
    const key = sender.id + ':' + action;
    const previous = active.get(key);
    if (previous) { previous.worker.terminate(); previous.resolve({ cancelled: true }); }
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./worker.js', import.meta.url), { workerData: { action, payload } });
      const entry = { worker, resolve };
      active.set(key, entry);
      const timer = setTimeout(() => {
        worker.terminate();
        if (active.get(key) === entry) active.delete(key);
        reject(new Error('计算超时，请减少输入或步骤'));
      }, 60000);
      const finish = () => {
        clearTimeout(timer);
        if (active.get(key) === entry) active.delete(key);
      };
      worker.once('message', message => {
        finish(); worker.terminate();
        if (message.ok) resolve(message.value); else reject(new Error(message.message));
      });
      worker.once('error', () => { finish(); reject(new Error('本地计算失败')); });
      worker.once('exit', code => {
        finish();
        if (code !== 0) reject(new Error('计算已停止'));
      });
    });
  });
}
