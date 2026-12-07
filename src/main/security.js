import { app, shell } from 'electron';
import { log, logWarn } from './logger.js';

const ALLOWED_APP_ORIGIN = 'app://bundle/';

/**
 * 渲染进程安全策略：不允许任意导航/新窗口/权限申请。
 * 外链仅允许 https，并交给系统浏览器打开。
 */
export function applySecurityPolicy() {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      try {
        const target = new URL(url);
        if (target.protocol === 'https:') {
          shell.openExternal(target.toString()).catch((error) => logWarn('打开外部链接失败', error.message));
        }
      } catch {
        /* 非法 URL 直接忽略 */
      }
      return { action: 'deny' };
    });

    contents.on('will-navigate', (event, url) => {
      if (!url.startsWith(ALLOWED_APP_ORIGIN)) {
        event.preventDefault();
        logWarn('已拦截页面导航', url);
      }
    });

    contents.on('will-attach-webview', (event) => {
      event.preventDefault();
      logWarn('已拦截 webview 注入');
    });

    contents.session.setPermissionRequestHandler((_webContents, permission, callback) => {
      logWarn('已拒绝权限申请', permission);
      callback(false);
    });

    contents.session.setPermissionCheckHandler(() => false);

    contents.on('render-process-gone', (_event, details) => {
      log('渲染进程异常退出', details);
    });
  });
}
