import { BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readRes, buildRes, decodeText } from './archive.js';

const sessions = new Map();
let smokeFiles = null;
export function setTabularSmokeFiles(files) {
  if (!process.argv.includes('--smoke')) throw new Error('仅冒烟模式可设置测试文件');
  smokeFiles = files;
}
const MAX_BYTES = 64 * 1024 * 1024;
const filters = kind => [{ name: kind === 'res' ? 'RES 文件' : 'CSV 文件', extensions: [kind] }];

export function registerResIpc() {
  ipcMain.handle('tabular:open', async (event, kind, droppedPath) => {
    if (!['res', 'csv'].includes(kind)) throw new Error('文件类型不支持');
    let filename = droppedPath;
    if (!filename && smokeFiles?.open?.length) filename = smokeFiles.open.shift();
    if (!filename) {
      const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
        title: kind === 'res' ? '打开 RES' : '打开 CSV', properties: ['openFile'], filters: filters(kind)
      });
      if (result.canceled) return null;
      filename = result.filePaths[0];
    }
    if (typeof filename !== 'string' || path.extname(filename).toLowerCase() !== '.' + kind) throw new Error('文件扩展名不正确');
    const stat = await fs.stat(filename);
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('文件不可读取或超过 64 MB');
    const bytes = await fs.readFile(filename);
    const archive = kind === 'res' ? readRes(bytes) : null;
    const tables = archive ? archive.tables.map(name => ({ name, text: decodeText(archive.inner[name]) }))
      : [{ name: path.basename(filename), text: decodeText(bytes) }];
    const token = randomUUID();
    sessions.set(token, { owner: event.sender.id, filename, archive, bytes });
    return { token, name: path.basename(filename), tables };
  });
  ipcMain.handle('tabular:release', (event, token) => {
    if (sessions.get(token)?.owner === event.sender.id) sessions.delete(token);
  });
  ipcMain.handle('tabular:save-res', async (event, token, changes, mode) => {
    const session = sessions.get(token);
    if (!session?.archive || session.owner !== event.sender.id) throw new Error('RES 会话已失效');
    if (!Array.isArray(changes) || changes.length > 100000) throw new Error('修改数据无效');
    const win = BrowserWindow.fromWebContents(event.sender);
    let target;
    if (mode === 'overwrite' && smokeFiles && smokeFiles.allowed.includes(session.filename)) {
      target = session.filename;
    } else if (mode === 'overwrite') {
      const answer = await dialog.showMessageBox(win, { type: 'warning', title: '覆盖原包',
        message: '确定覆盖原 RES 文件？', detail: session.filename, buttons: ['取消', '备份并覆盖'], defaultId: 0, cancelId: 0 });
      if (answer.response !== 1) return null;
      target = session.filename;
    } else if (mode === 'new' && smokeFiles?.output) {
      target = smokeFiles.output;
    } else if (mode === 'new') {
      const result = await dialog.showSaveDialog(win, { title: '生成新的 RES',
        defaultPath: path.join(path.dirname(session.filename), path.basename(session.filename, path.extname(session.filename)) + '-修改.res'),
        filters: filters('res'), properties: ['showOverwriteConfirmation'] });
      if (result.canceled) return null;
      target = result.filePath;
      if (path.extname(target).toLowerCase() !== '.res') target += '.res';
      if (path.resolve(target).toLowerCase() === path.resolve(session.filename).toLowerCase())
        throw new Error('请使用覆盖原包操作修改原文件');
    } else throw new Error('保存方式无效');
    const output = buildRes(session.archive, changes);
    const temporary = target + '.' + randomUUID() + '.tmp';
    let backup = null;
    try {
      await fs.writeFile(temporary, output, { flag: 'wx' });
      if (mode === 'overwrite') {
        const current = await fs.readFile(target);
        if (!current.equals(session.bytes)) throw new Error('原包已被其他程序修改，请重新打开后再覆盖');
        backup = target + '.' + randomUUID() + '.bak';
        await fs.copyFile(target, backup, fs.constants.COPYFILE_EXCL);
      }
      if (mode === 'new') await fs.link(temporary, target);
      else await fs.rename(temporary, target);
    } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
    let tables;
    if (mode === 'overwrite') {
      session.bytes = Buffer.from(output);
      session.archive = readRes(output);
      tables = session.archive.tables.map(name => ({ name, text: decodeText(session.archive.inner[name]) }));
    }
    return { path: target, backup, tables };
  });
}
