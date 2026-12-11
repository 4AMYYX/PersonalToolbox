import { app, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 冒烟测试：仅在 `electron . --smoke` 下启用。
 * 渲染进程负责驱动界面并上报结果，主进程负责截图、落盘、退出码。
 */
export function runSmoke(win) {
  const captures = [];
  const outputArgument = process.argv.find((argument) => argument.startsWith('--smoke-output-dir='));
  const screenshotsDir = outputArgument
    ? path.resolve(outputArgument.slice('--smoke-output-dir='.length))
    : path.join(app.getAppPath(), 'docs', 'screenshots');
  fs.mkdirSync(screenshotsDir, { recursive: true });

  const timeout = setTimeout(() => {
    console.error('[smoke] 超时（120s），界面可能未完成启动');
    app.exit(2);
  }, 120_000);

  ipcMain.handle('smoke:capture', async (_event, name) => {
    const safeName = String(name || 'shot').replace(/[^a-z0-9_-]/gi, '-');
    const image = await win.capturePage();
    const file = path.join(screenshotsDir, `${safeName}.png`);
    fs.writeFileSync(file, image.toPNG());
    captures.push(file);
    console.log(`[smoke] 截图 ${file}`);
    return file;
  });

  ipcMain.handle('smoke:done', (_event, result) => {
    clearTimeout(timeout);
    const payload = {
      ...(result && typeof result === 'object' ? result : { failed: 1 }),
      captures,
      finishedAt: new Date().toISOString()
    };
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
