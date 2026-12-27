import { registerAppIpc } from './app.js';
import { registerHttpIpc } from './http.js';
import { registerStoreIpc } from './store.js';
import { registerPlatformDataIpc } from './platform-data.js';
import { registerCryptoIpc } from '../crypto/service.js';

export function registerIpc() {
  registerAppIpc();
  registerHttpIpc();
  registerStoreIpc();
  registerPlatformDataIpc();
  registerCryptoIpc();
}
