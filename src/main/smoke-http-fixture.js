import { preparePlatformRequest } from './signers/index.js';

let fixture = null;
export function configureSmokeHttpFixture(value) {
  if (!process.argv.includes('--smoke')) throw new Error('仅冒烟测试可配置模拟响应');
  fixture = value ? structuredClone(value) : null;
}

export async function smokeHttpResponse(payload) {
  if (!process.argv.includes('--smoke') || !fixture) return null;
  const current = structuredClone(fixture);
  const requestSnapshot = preparePlatformRequest(payload);
  await new Promise((resolve) => setTimeout(resolve, current.delay || 0));
  return {
    ok: (current.status ?? 200) >= 200 && (current.status ?? 200) < 300,
    status: current.status ?? 200, statusText: 'SMOKE',
    body: current.body ?? '{"smoke":true}', headers: current.headers || { 'x-smoke': 'fixture-response' },
    ms: current.delay || 1, size: String(current.body || '').length,
    finalUrl: requestSnapshot.url, redirected: false,
    ...(current.error ? { error: { message: current.error } } : {}), requestSnapshot
  };
}
