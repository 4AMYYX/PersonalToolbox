import { app, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { configureSmokeHttpFixture } from './smoke-http-fixture.js';

/**
 * 冒烟测试：仅在 `electron . --smoke` 下启用。
 * 渲染进程负责驱动界面并上报结果，主进程负责截图、落盘、退出码。
 */
export function runSmoke(win) {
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

  ipcMain.handle('smoke:http-fixture', (_event, fixture) => {
    configureSmokeHttpFixture(fixture);
    return true;
  });

  ipcMain.handle('smoke:capture', async (_event, name) => {
    const safeName = String(name || 'shot').replace(/[^a-z0-9_-]/gi, '-');
    const revealForCapture = safeName === 'xml-tool' && !win.isVisible();
    if (revealForCapture) {
      win.showInactive();
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    const image = await win.capturePage();
    if (revealForCapture) win.hide();
    const file = path.join(screenshotsDir, `${safeName}.png`);
    fs.writeFileSync(file, image.toPNG());
    captures.push(file);
    console.log(`[smoke] 截图 ${file}`);
    return file;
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
