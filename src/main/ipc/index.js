import { registerAppIpc } from './app.js';
import { registerHttpIpc } from './http.js';
import { registerStoreIpc } from './store.js';

export function registerIpc() {
  registerAppIpc();
  registerHttpIpc();
  registerStoreIpc();
}
