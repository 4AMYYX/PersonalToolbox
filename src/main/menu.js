import { app, Menu, shell } from 'electron';
import { getLogDir, logError } from './logger.js';
import { NAVIGATION_ITEMS, NAVIGATION_DIRECTORIES } from '../shared/navigation.js';

const NAV_ITEMS = NAVIGATION_ITEMS;

export function buildApplicationMenu(getWindow) {
  const send = (id) => {
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    win.webContents.send('nav:goto', id);
  };
  const toggleDirectory = (id) => {
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    win.webContents.send('nav:toggle-directory', id);
  };

  const openPath = async (target, label) => {
    try {
      const error = await shell.openPath(target);
      if (error) throw new Error(error);
    } catch (error) {
      logError(`打开${label}失败`, error);
    }
  };

  const isDev = !app.isPackaged;

  const template = [];

  if (process.platform === 'darwin') {
    template.push({
      label: app.name,
      submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'quit' }]
    });
  }

  template.push({
    label: '文件',
    submenu: [
      { id: 'file:settings', label: '设置', click: () => send('settings') },
      { type: 'separator' },
      { label: '打开数据目录', click: () => openPath(app.getPath('userData'), '数据目录') },
      { label: '打开日志目录', click: () => openPath(getLogDir(), '日志目录') },
      { type: 'separator' },
      { role: 'quit', label: '退出' }
    ]
  });

  template.push({
    label: '视图',
    submenu: [
      { role: 'reload', label: '重新加载界面' },
      { role: 'forceReload', label: '强制重新加载' },
      ...(isDev ? [{ role: 'toggleDevTools', label: '开发者工具' }] : []),
      { type: 'separator' },
      { role: 'resetZoom', label: '实际大小' },
      { role: 'zoomIn', label: '放大' },
      { role: 'zoomOut', label: '缩小' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: '全屏' }
    ]
  });

  template.push({
    label: '工具',
    submenu: [
      ...NAVIGATION_DIRECTORIES.map(item => ({
        id: `directory:${item.id}`, label: `展开/折叠${item.label}`, accelerator: item.accelerator,
        click: () => toggleDirectory(item.id)
      })),
      { type: 'separator' },
      { label: '打开具体工具', submenu: NAV_ITEMS.map(item => ({
        id: `tool:${item.id}`, label: item.label, click: () => send(item.id)
      })) }
    ]
  });

  template.push({
    label: '帮助',
    submenu: [
      { label: '关于个人工具箱', click: () => send('about') },
      { label: '打开日志目录', click: () => openPath(getLogDir(), '日志目录') },
      { type: 'separator' },
      { label: `版本 ${app.getVersion()}`, enabled: false }
    ]
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
