import { registerAppIpc } from './app.js';
import { registerHttpIpc } from './http.js';
import { registerStoreIpc } from './store.js';
import { registerPlatformDataIpc } from './platform-data.js';
import { registerCryptoIpc } from '../crypto/service.js';
import { registerEnvironmentIpc } from '../environment/service.js';
import { registerResIpc } from '../res/service.js';
import { registerArchiveUpdateIpc } from '../archive-update/service.js';

export function registerIpc() {
  registerAppIpc();
  registerHttpIpc();
  registerStoreIpc();
  registerPlatformDataIpc();
  registerCryptoIpc();
  registerEnvironmentIpc();
  registerResIpc();
  registerArchiveUpdateIpc();
}
