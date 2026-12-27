import { parentPort, workerData } from 'node:worker_threads';
import { runPipeline, generateKeys } from './engine.js';
try {
  const value = workerData.action === 'keys' ? await generateKeys(workerData.payload) : runPipeline(workerData.payload);
  parentPort.postMessage({ ok: true, value });
} catch (error) {
  parentPort.postMessage({ ok: false, message: String(error.message || '计算失败').slice(0, 180) });
}
