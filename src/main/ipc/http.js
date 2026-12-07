import { ipcMain } from 'electron';
import { forward } from '../http-core.js';

export function registerHttpIpc() {
  ipcMain.handle('http:request', (_event, payload) => forward(payload));
}
