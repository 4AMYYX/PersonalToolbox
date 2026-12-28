import { app, ipcMain, Menu } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { configureSmokeHttpFixture } from './smoke-http-fixture.js';
import { setTabularSmokeFiles } from './res/service.js';
import { readRes, decodeText } from './res/archive.js';
import { resSecret } from './res/md5-crypt.js';
import { parseCsv } from '../shared/tabular/csv.js';
import { zipSync, strToU8 } from 'fflate';

/**
 * 冒烟测试：仅在 `electron . --smoke` 下启用。
 * 渲染进程负责驱动界面并上报结果，主进程负责截图、落盘、退出码。
 */
export function runSmoke(win) {
  if (process.argv.includes('--smoke-update')) {
    void import('./archive-update/smoke.js').then(module => module.registerUpdateSmoke());
  }
  let tabularDir;
  ipcMain.handle('smoke:tabular-prepare', () => {
    tabularDir = fs.mkdtempSync(path.join(app.getPath('userData'), 'tabular-'));
    const fixtureDir = process.env.RES_FIXTURE_DIR || 'C:/Users/YYYYX/Desktop/test/diff-res';
    const fixtures = fs.existsSync(fixtureDir) ? fs.readdirSync(fixtureDir).filter(n => n.endsWith('.res')).slice(0, 2) : [];
    const paths = [0, 1].map(i => {
      const target = path.join(tabularDir, 'sample-' + i + '.res');
      if (fixtures[i]) fs.copyFileSync(path.join(fixtureDir, fixtures[i]), target);
      else {
        const adapter = zipSync({ 'table.csv': strToU8('id,value\n1,' + i) });
        fs.writeFileSync(target, zipSync({ 'adapter.cfg': adapter, 'res.config': strToU8('type : STANDARD_CONFIGS\nsecret : ' + resSecret(adapter)) }));
      }
      return target;
    });
    const csv = [0, 1].map(i => {
      const target = path.join(tabularDir, 'sample-' + i + '.csv');
      fs.writeFileSync(target, 'id,value\n1,' + i);
      return target;
    });
    setTabularSmokeFiles({ open: [...paths, paths[0], paths[0], ...csv], output: path.join(tabularDir, 'generated.res'), allowed: paths });
    return true;
  });
  ipcMain.handle('smoke:tabular-verify', (_event, overwrite) => {
    const filename = path.join(tabularDir, overwrite ? 'sample-0.res' : 'generated.res');
    if (!fs.existsSync(filename)) return false;
    const output = readRes(fs.readFileSync(filename));
    const secret = output.config.split(/\r?\n/).find(l => /^\s*secret\s*:/i.test(l))?.split(':').slice(1).join(':').trim();
    const doc = parseCsv(decodeText(output.inner[output.tables[0]]));
    return secret === resSecret(output.outer['adapter.cfg']) && doc.values[doc.dataStart]?.[0] === 'SMOKE_EDIT';
  });
  ipcMain.handle('smoke:navigation-menu', (_event, directoryId) => {
    const menu = Menu.getApplicationMenu();
    const read = items => items.flatMap(item => [{ id: item.id, label: item.label, accelerator: item.accelerator || null },
      ...(item.submenu ? read(item.submenu.items) : [])]);
    if (directoryId) {
      const item = menu.getMenuItemById(`directory:${directoryId}`);
      if (!item) throw new Error('Unknown directory menu item');
      item.click(item, win, {});
    }
    return read(menu.items);
  });
  // Native editing tests use an isolated clipboard and never overwrite the user's clipboard.
  let testClipboard = '';
  ipcMain.removeHandler('clipboard:write');
  ipcMain.removeHandler('clipboard:read');
  ipcMain.handle('clipboard:write', (_event, text) => { testClipboard = String(text ?? ''); return true; });
  ipcMain.handle('clipboard:read', () => testClipboard);
  ipcMain.handle('smoke:text-input', async (_event, input) => {
    if (input.type === 'text') {
      if (typeof input.text !== 'string' || input.text.length > 2000) throw new Error('Invalid smoke input');
      await win.webContents.insertText(input.text);
    } else if (input.type === 'key') {
      if (!['f', 'a', 'z', 'Enter', 'Escape'].includes(input.key)) throw new Error('Invalid smoke key');
      const modifiers = (input.modifiers || []).filter(value => ['control', 'meta', 'shift', 'alt'].includes(value));
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: input.key, modifiers });
      if (input.key === 'f' && !modifiers.length) win.webContents.sendInputEvent({ type: 'char', keyCode: 'f' });
      if (input.key === 'Enter' && input.character === true) win.webContents.sendInputEvent({ type: 'char', keyCode: '\r', modifiers });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: input.key, modifiers });
    } else if (input.type === 'composition') {
      const debuggerApi = win.webContents.debugger;
      debuggerApi.attach('1.3');
      try { await debuggerApi.sendCommand('Input.imeSetComposition', { text: '中文', selectionStart: 2, selectionEnd: 2 }); }
      finally { debuggerApi.detach(); }
    } else throw new Error('Invalid smoke input type');
    return true;
  });
  win.webContents.on('console-message', (_event, ...args) => {
    const details = args[0] && typeof args[0] === 'object' ? args[0] : { level: args[0], message: args[1] };
    if (details.level === 'error' || Number(details.level) >= 2) console.error('[smoke renderer]', details.message);
  });
  const captures = [];
  let extraResults = [];
  const outputArgument = process.argv.find((argument) => argument.startsWith('--smoke-output-dir='));
  const screenshotsDir = outputArgument
    ? path.resolve(outputArgument.slice('--smoke-output-dir='.length))
    : path.join(app.getAppPath(), 'docs', 'screenshots');
  fs.mkdirSync(screenshotsDir, { recursive: true });

  const timeout = setTimeout(() => {
    console.error('[smoke] 超时（240s），界面可能未完成测试');
    app.exit(2);
  }, 240_000);

  ipcMain.handle('smoke:viewport', (_event, size) => {
    const width = Number(size?.width);
    const height = Number(size?.height);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1120 || width > 2560 || height < 650 || height > 1600) throw new Error('冒烟窗口尺寸无效');
    win.setContentSize(width, height);
    return true;
  });

  // Hidden test windows cannot reliably enter keyboard focus-visible modality.
  // Force only this CSS pseudo state through Chromium, without focusing the OS window.
  ipcMain.handle('smoke:request-tab-focus-style', async () => {
    const debuggerApi = win.webContents.debugger;
    debuggerApi.attach('1.3');
    try {
      await debuggerApi.sendCommand('DOM.enable');
      await debuggerApi.sendCommand('CSS.enable');
      const { root } = await debuggerApi.sendCommand('DOM.getDocument');
      const { nodeId } = await debuggerApi.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: '.request-tab[aria-selected="true"]' });
      await debuggerApi.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus-visible'] });
      return await win.webContents.executeJavaScript(`(() => {
        const tab = document.querySelector('.request-tab[aria-selected="true"]');
        const inner = getComputedStyle(tab), group = getComputedStyle(tab.parentElement);
        return { focused: document.activeElement === tab, innerOutline: inner.outlineStyle, groupOutline: group.outlineStyle, offset: group.outlineOffset };
      })()`);
    } finally { debuggerApi.detach(); }
  });

  ipcMain.handle('smoke:http-fixture', (_event, fixture) => {
    configureSmokeHttpFixture(fixture);
    return true;
  });

  ipcMain.handle('smoke:glass-preferences', async () => {
    const debuggerApi = win.webContents.debugger;
    debuggerApi.attach('1.3');
    const read = () => win.webContents.executeJavaScript(`(() => {
      const style = getComputedStyle(document.querySelector('.sidebar'));
      return { effects: document.documentElement.dataset.glassEffects, filter: style.backdropFilter,
        background: style.backgroundColor, pageBackground: getComputedStyle(document.body).background };
    })()`);
    try {
      const before = await read();
      await debuggerApi.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
      await new Promise((resolve) => setTimeout(resolve, 220));
      const reduced = await read();
      await debuggerApi.sendCommand('Emulation.setEmulatedMedia', { features: [] });
      await new Promise((resolve) => setTimeout(resolve, 220));
      return { before, reduced, restored: await read() };
    } finally { debuggerApi.detach(); }
  });

  ipcMain.handle('smoke:glass-samples', async () => {
    const reveal = !win.isVisible();
    if (reveal) win.showInactive();
    try {
      await new Promise((resolve) => setTimeout(resolve, 120));
      const bounds = await win.webContents.executeJavaScript(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
        const r = document.getElementById('glass-optics-pane').getBoundingClientRect();
        resolve({ x: r.x, y: r.y, width: r.width, height: r.height, viewportWidth: innerWidth, viewportHeight: innerHeight });
      })))`);
      const image = await win.capturePage(undefined, { stayHidden: true, stayAwake: true });
      const normalized = image.resize({ width: bounds.viewportWidth, height: bounds.viewportHeight });
      const pixels = normalized.toBitmap({ scaleFactor: 1 });
      const stride = bounds.viewportWidth;
      const rim = [], centre = [];
      for (let y = 3; y < bounds.height - 3; y += 2) {
        for (let x = 3; x < bounds.width - 3; x += 2) {
          const edge = x < 18 || y < 18 || x >= bounds.width - 18 || y >= bounds.height - 18;
          const middle = x > bounds.width / 3 && x < bounds.width * 2 / 3 && y > bounds.height / 3 && y < bounds.height * 2 / 3;
          if (!edge && !middle) continue;
          const index = (Math.round(bounds.y + y) * stride + Math.round(bounds.x + x)) * 4;
          (edge ? rim : centre).push(pixels[index], pixels[index + 1], pixels[index + 2]);
        }
      }
      return { rim, centre };
    } finally { if (reveal) win.hide(); }
  });

  ipcMain.handle('smoke:capture', async (_event, name) => {
    const safeName = String(name || 'shot').replace(/[^a-z0-9_-]/gi, '-');
    // Resizing a hidden window can suspend animation frames, even without
    // background throttling. Reveal without activation for every capture.
    const revealForCapture = !win.isVisible();
    try {
      if (revealForCapture) {
        win.showInactive();
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
      await win.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      const image = await win.capturePage(undefined, { stayHidden: true, stayAwake: true });
      const file = path.join(screenshotsDir, `${safeName}.png`);
      fs.writeFileSync(file, image.toPNG());
      captures.push(file);
      console.log(`[smoke] 截图 ${file}`);
      return file;
    } finally {
      if (revealForCapture && !win.isDestroyed()) win.hide();
    }
  });

  ipcMain.handle('smoke:record', (_event, results) => {
    extraResults = Array.isArray(results) ? results : [];
    console.log(`[smoke] 京东补充回归 ${extraResults.filter((entry) => entry.ok).length}/${extraResults.length}`);
    for (const entry of extraResults.filter((item) => !item.ok)) console.error('[smoke] 京东回归失败', entry.name, entry.detail);
    return true;
  });

  ipcMain.handle('smoke:done', (_event, result) => {
    clearTimeout(timeout);
    const payload = {
      ...(result && typeof result === 'object' ? result : { failed: 1 }),
      captures,
      finishedAt: new Date().toISOString()
    };
    payload.results = [...extraResults, ...(payload.results || [])];
    payload.total = payload.results.length;
    payload.passed = payload.results.filter((entry) => entry.ok).length;
    payload.failed = payload.results.filter((entry) => !entry.ok).length;
    fs.writeFileSync(path.join(screenshotsDir, 'smoke-report.json'), JSON.stringify(payload, null, 2), 'utf8');
    console.log('[smoke] 结果', JSON.stringify(payload));
    app.exit(payload.failed ? 1 : 0);
  });

  win.webContents.on('did-fail-load', (_event, code, description) => {
    console.error(`[smoke] 页面加载失败 ${code} ${description}`);
    clearTimeout(timeout);
    app.exit(2);
  });
}
