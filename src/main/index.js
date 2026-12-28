import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerAppScheme, handleAppProtocol } from './protocol.js';
import { createMainWindow } from './window.js';
import { registerIpc } from './ipc/index.js';
import { buildApplicationMenu } from './menu.js';
import { applySecurityPolicy } from './security.js';
import { runSmoke } from './smoke.js';
import { log, logError } from './logger.js';
import { stopUpdateCore } from './archive-update/service.js';

const isSmoke = process.argv.includes('--smoke');

app.setName('PersonalToolbox');
app.on('before-quit', () => { void stopUpdateCore(); });
app.on('will-quit', () => { void stopUpdateCore(); });
if (isSmoke) {
  // Never run UI tests against the user's real settings, credentials or cache.
  const isolatedData = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-toolbox-smoke-'));
  app.setPath('userData', isolatedData);
  app.setPath('sessionData', isolatedData);
  console.log(`[smoke] 独立数据目录 ${isolatedData}`);
}
registerAppScheme();
applySecurityPolicy();

process.on('uncaughtException', (error) => logError('主进程未捕获异常', error));
process.on('unhandledRejection', (reason) => logError('主进程未处理 Promise 拒绝', reason));

const gotSingleInstanceLock = isSmoke ? true : app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  let mainWindow = null;

  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(() => {
      app.setAppUserModelId('com.personaltoolbox.desktop');
      handleAppProtocol();
      registerIpc();
      mainWindow = createMainWindow({ smoke: isSmoke });
      buildApplicationMenu(() => mainWindow);
      if (isSmoke) runSmoke(mainWindow);
      log(`应用启动 v${app.getVersion()}，Electron ${process.versions.electron}`);

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length > 0) return;
        mainWindow = createMainWindow();
        buildApplicationMenu(() => mainWindow);
      });
    })
    .catch((error) => {
      logError('启动失败', error);
      app.exit(1);
    });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || isSmoke) app.quit();
  });
}
