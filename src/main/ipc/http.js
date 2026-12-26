import { ipcMain } from 'electron';
import { forward } from '../http-core.js';
import { smokeHttpResponse } from '../smoke-http-fixture.js';

export function registerHttpIpc() {
  // `jd-sp-api` payloads are signed here in main; forward returns the usual
  // transport result plus requestSnapshot (including on status-0 failures).
  ipcMain.handle('http:request', async (_event, payload) => (await smokeHttpResponse(payload)) || forward(payload));
}
