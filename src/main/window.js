import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadWindowState, trackWindowState } from './window-state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ICON = path.resolve(__dirname, '..', '..', 'build', 'icon.png');

export function createMainWindow({ smoke = false } = {}) {
  const saved = smoke ? { width: 1440, height: 900, maximized: false } : loadWindowState();

  const win = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    x: saved.x,
    y: saved.y,
    minWidth: 1120,
    minHeight: 700,
    show: false,
    title: '接口测试工具箱',
    icon: APP_ICON,
    backgroundColor: '#f3f5f9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.resolve(__dirname, '..', 'preload', 'index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
      backgroundThrottling: !smoke,
      additionalArguments: smoke ? ['--toolbox-smoke'] : []
    }
  });

  win.setMenuBarVisibility(false);

  win.loadURL('app://bundle/index.html' + (smoke ? `?smoke=1${process.argv.includes('--smoke-env-menu') ? '&envmenu=1' : ''}${process.argv.includes('--smoke-update') ? '&update=1' : ''}${process.argv.includes('--smoke-tabular') ? '&tabular=1' : ''}${process.argv.includes('--smoke-material') ? '&material=1' : ''}${process.argv.includes('--smoke-logistics') ? '&logistics=1' : ''}${process.argv.includes('--smoke-expanded') ? '&expanded=1' : ''}${process.argv.includes('--smoke-sidebar') ? '&sidebar=1' : ''}${process.argv.includes('--smoke-crypto') ? '&crypto=1' : ''}${process.argv.includes('--smoke-diff') ? '&diff=1' : ''}${process.argv.includes('--smoke-text') ? '&text=1' : ''}` : ''));
  if (saved.maximized && !smoke) win.maximize();
  win.once('ready-to-show', () => { if (!smoke) win.show(); });
  if (!smoke) trackWindowState(win);

  return win;
}
