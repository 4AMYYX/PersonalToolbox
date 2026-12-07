/**
 * 真实网关连通性检查（可选，手动运行）：
 *   npm run test:live
 *
 * 使用假凭据 + 空报文，网关应返回 400（验签失败）或 503（参数校验失败）。
 * 不会、也不能产生真实运单。
 */
import https from 'node:https';
import { buildHeaders, signRequest } from '../src/renderer/tools/jos-tester/signing.js';

const url = 'https://api-cn.jd.com/rest/sp-order/v0/waybills';
const timestamp = Date.now();
const signed = signRequest(
  {
    token: 'test-token-placeholder',
    appKey: 'test-app-key-placeholder',
    secret: 'test-secret-placeholder',
    method: 'POST',
    body: '{}'
  },
  timestamp
);
const headers = buildHeaders(
  {
    token: 'test-token-placeholder',
    appKey: 'test-app-key-placeholder',
    identity: 'vender',
    body: signed.body
  },
  signed.timestamp,
  signed.sign
);

console.log('[live] POST', url);
console.log('[live] timestamp', signed.timestamp, 'sign', signed.sign);

const request = https.request(
  url,
  { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(signed.body) }, timeout: 20_000 },
  (response) => {
    const chunks = [];
    response.on('data', (chunk) => chunks.push(chunk));
    response.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      console.log('[live] HTTP', response.statusCode);
      console.log('[live] body', text.slice(0, 600));
      const expected = response.statusCode === 400 || response.statusCode === 503;
      if (!expected) {
        console.error('[live] 预期 400/503，实际为', response.statusCode);
        process.exit(1);
      }
      console.log('[live] OK：网关可达，且严格按签名/参数校验。');
    });
  }
);

request.on('timeout', () => request.destroy(new Error('请求超时')));
request.on('error', (error) => {
  console.error('[live] 请求失败：', error.message);
  process.exit(1);
});
request.write(signed.body);
request.end();
