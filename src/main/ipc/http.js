import { ipcMain } from 'electron';
import { forward } from '../http-core.js';
import { smokeHttpResponse } from '../smoke-http-fixture.js';
import { environmentResolver, resolveHttpPayload, redactEnvironment } from '../environment/service.js';

export function registerHttpIpc() {
  // `jd-sp-api` payloads are signed here in main; forward returns the usual
  // transport result plus requestSnapshot (including on status-0 failures).
  ipcMain.handle('http:request', async (_event, payload) => {
    const { resolve, secrets } = await environmentResolver();
    const resolved = resolveHttpPayload(payload, resolve);
    try {
      const result = (await smokeHttpResponse(resolved)) || await forward(resolved);
      return secrets.size ? redactEnvironment(result, secrets) : result;
    } catch (error) {
      throw new Error(secrets.size ? redactEnvironment(String(error.message), secrets) : error.message);
    }
  });
}
