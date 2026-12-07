import { app, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_STATE = { width: 1440, height: 900 };
const MIN_WIDTH = 1120;
const MIN_HEIGHT = 700;

const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function intersects(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function loadWindowState() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) || {};
  } catch {
    /* 首次启动 */
  }

  const workArea = screen.getPrimaryDisplay().workArea;
  const width = Math.min(Math.max(Number(saved.width) || DEFAULT_STATE.width, MIN_WIDTH), workArea.width);
  const height = Math.min(Math.max(Number(saved.height) || DEFAULT_STATE.height, MIN_HEIGHT), workArea.height);
  const state = { width, height, maximized: Boolean(saved.maximized) };

  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const bounds = { x: saved.x, y: saved.y, width, height };
    const visible = screen.getAllDisplays().some((display) => intersects(bounds, display.workArea));
    if (visible) {
      state.x = saved.x;
      state.y = saved.y;
    }
  }

  return state;
}

export function trackWindowState(win) {
  let timer = null;

  const write = () => {
    if (!win || win.isDestroyed()) return;
    try {
      const bounds = win.getNormalBounds();
      const payload = {
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        maximized: win.isMaximized()
      };
      fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
      fs.writeFileSync(stateFile(), JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      /* 忽略窗口状态写入失败 */
    }
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(write, 400);
  };

  win.on('resize', schedule);
  win.on('move', schedule);
  win.on('maximize', schedule);
  win.on('unmaximize', schedule);
  win.on('close', () => {
    clearTimeout(timer);
    write();
  });
}
