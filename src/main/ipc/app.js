import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { getAppInfo } from '../version.js';
import { getLogDir } from '../logger.js';
import { requestApplicationRestart } from '../restart.js';

const MAX_SAVE_BYTES = 64 * 1024 * 1024;

function parentWindow(event) {
  return BrowserWindow.fromWebContents(event.sender) || undefined;
}

function sanitizeFileName(name) {
  const cleaned = String(name || 'file')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return cleaned || 'file';
}

export function registerAppIpc() {
  ipcMain.handle('app:info', () => getAppInfo());

  ipcMain.handle('app:restart', (event) => {
    if (!parentWindow(event)) throw new Error('重启只能从客户端窗口发起');
    return requestApplicationRestart(app);
  });

  ipcMain.handle('app:set-theme', (_event, source) => {
    if (!['system', 'light', 'dark'].includes(source)) throw new Error('主题参数不合法');
    nativeTheme.themeSource = source;
    return nativeTheme.shouldUseDarkColors;
  });

  ipcMain.handle('app:open-data-dir', async () => {
    const dir = app.getPath('userData');
    await fs.promises.mkdir(dir, { recursive: true });
    const error = await shell.openPath(dir);
    if (error) throw new Error(error);
    return true;
  });

  ipcMain.handle('app:open-log-dir', async () => {
    const error = await shell.openPath(getLogDir());
    if (error) throw new Error(error);
    return true;
  });

  ipcMain.handle('clipboard:write', async (_event, text) => {
    const value = String(text ?? '');
    if (Buffer.byteLength(value, 'utf8') > 16 * 1024 * 1024) throw new Error('复制内容过大');
    await clipboard.writeText(value);
    return true;
  });

  ipcMain.handle('clipboard:read', async () => {
    const value = await clipboard.readText();
    if (Buffer.byteLength(value, 'utf8') > 16 * 1024 * 1024) throw new Error('剪贴板内容过大');
    return value;
  });

  ipcMain.handle('shell:open-external', async (_event, url) => {
    let target;
    try {
      target = new URL(String(url));
    } catch {
      throw new Error('链接不合法');
    }
    if (target.protocol !== 'https:') throw new Error('只允许打开 https 链接');
    await shell.openExternal(target.toString());
    return true;
  });

  ipcMain.handle('file:save-text', async (event, options) => {
    const payload = options && typeof options === 'object' ? options : {};
    const content = String(payload.content ?? '');
    if (Buffer.byteLength(content, 'utf8') > MAX_SAVE_BYTES) throw new Error('内容超过 64 MB，无法保存');

    const defaultName = sanitizeFileName(payload.defaultName || 'response.json');
    const filters = Array.isArray(payload.filters) && payload.filters.length
      ? payload.filters
      : [
          { name: 'JSON', extensions: ['json'] },
          { name: '文本', extensions: ['txt'] },
          { name: '全部文件', extensions: ['*'] }
        ];

    const result = await dialog.showSaveDialog(parentWindow(event), {
      title: payload.title || '保存文件',
      defaultPath: path.join(app.getPath('downloads'), defaultName),
      filters,
      properties: ['createDirectory', 'showOverwriteConfirmation']
    });

    if (result.canceled || !result.filePath) return { saved: false };
    await fs.promises.writeFile(result.filePath, content, 'utf8');
    return { saved: true, path: result.filePath };
  });
}
