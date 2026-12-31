import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { UpdateBridge } from './bridge.js';

const sessions = new Map();
let bridge, smokeFiles;
export function updateResources() {
  return app.isPackaged ? path.join(process.resourcesPath, 'archive-update') : path.join(app.getAppPath(), 'resources/archive-update');
}
function engine() {
  if (!bridge) {
    const resources = updateResources();
    const core = JSON.parse(readFileSync(path.join(resources,'core.json'),'utf8'));
    if (!/^toolbox-update-core-[a-f0-9]+\.jar$/.test(core.jar)) throw new Error('更新核心资源配置不正确');
    bridge = new UpdateBridge({ resources, jar: path.join(resources, core.jar),
      java: path.join(resources, 'runtime/bin', process.platform === 'win32' ? 'java.exe' : 'java'),
      tempRoot: path.join(app.getPath('temp'), 'personal-toolbox-archive-update') });
  }
  return bridge;
}
export async function stopUpdateCore() { await bridge?.stop(); }
export function setUpdateSmokeFiles(files) {
  if (!process.argv.includes('--smoke')) throw new Error('仅限冒烟环境');
  smokeFiles = files;
}
async function statFile(filename, allowed) {
  if (typeof filename !== 'string' || !allowed.includes(path.extname(filename).toLowerCase())) throw new Error('文件类型不正确');
  const resolved = await fs.realpath(filename), info = await fs.stat(resolved);
  if (!info.isFile() || info.size > 512 * 1024 * 1024) throw new Error('文件不可读取或超过 512 MB');
  return resolved;
}
const pushUndo = (session, side) => {
  session.undo[side].push([...session[side]]);
  if (session.undo[side].length > 30) session.undo[side].shift();
};
function view(session) {
  return { sessionId: session.id, revision: session.revision, kind: session.kind, inputMode: session.inputMode,
    sources: session.sources, target: session.target[0] || '', sourceInfo: session.sourceInfo, targetInfo: session.targetInfo,
    canUndoSources: Boolean(session.undo.sources.length), canUndoTarget: Boolean(session.undo.target.length), browser: session.browser };
}
async function invalidate(session) {
  if (session.plan) await engine().request('release-plan', { planId: session.plan.planId });
  if (session.comparison) await engine().request('release-comparison', { comparisonId: session.comparison.comparisonId });
  if (session.browser) await engine().request('browser-release', { browserId: session.browser.browserId });
  session.browser = null;
  session.comparison = null;
  session.plan = null; session.result = null;
}
export function registerArchiveUpdateIpc() {
  ipcMain.handle('archive-update:action', async (event, action, input = {}) => {
    if (action === 'open') {
      if (!['jar','war','compare','decompile'].includes(input.kind)) throw new Error('目标包类型不正确');
      const id = randomUUID();
      const session = { id, owner: event.sender.id, revision: 0, kind: input.kind, inputMode: input.kind === 'compare' ? 'jar' : 'class', sources: [], target: [], undo: { sources: [], target: [] }, plan: null, busy: false, knownPaths: new Set() };
      sessions.set(id, session);
      event.sender.once('destroyed', () => { for (const [id, item] of sessions) if (item.owner === event.sender.id) { sessions.delete(id); void invalidate(item).catch(() => {}); } });
      return view(session);
    }
    const session = sessions.get(input.sessionId);
    if (!session || session.owner !== event.sender.id) throw new Error('文件会话已失效，请重新打开工具');
    if (session.busy) throw new Error('当前操作尚未完成');
    session.busy = true;
    const progress = message => { if (!event.sender.isDestroyed()) event.sender.send('archive-update:progress', { sessionId: session.id, message }); };
    try {
      if (action === 'runtime') return await engine().request('ping', {}, progress);
      if (action === 'release') { await invalidate(session); sessions.delete(session.id); return true; }
      if (action === 'reveal') {
        if (!session.knownPaths.has(input.path)) throw new Error('只能打开当前会话中的文件位置');
        await fs.access(input.path);
        if (process.argv.includes('--smoke') && smokeFiles) { (smokeFiles.revealed ||= []).push(input.path); return true; }
        shell.showItemInFolder(input.path); return true;
      }
      if (session.kind === 'decompile') {
        if (['pick','clear','undo'].includes(action)) {
          let next = [];
          if (action === 'pick') {
            let files = smokeFiles?.pick?.shift();
            if (!files) {
              const chosen = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), { title:'选择反编译文件',properties:['openFile'],filters:[{name:'Java 字节码与归档',extensions:['class','jar','war']}] });
              if (chosen.canceled) return view(session);
              files = chosen.filePaths;
            }
            if (!Array.isArray(files) || files.length !== 1) throw new Error('请选择一个 class、JAR 或 WAR 文件');
            next = [await statFile(files[0],['.class','.jar','.war'])];
          } else if (action === 'undo') {
            if (!session.undo.sources.length) return view(session);
            next = session.undo.sources.at(-1);
            for (const file of next) await statFile(file,['.class','.jar','.war']);
          }
          const browser = next.length ? await engine().request('browser-open',{path:next[0]},progress) : null;
          try { await invalidate(session); } catch(error) { if (browser) await engine().request('browser-release',{browserId:browser.browserId}); throw error; }
          if (action === 'undo') session.undo.sources.pop(); else pushUndo(session,'sources');
          session.sources = next; session.browser = browser; session.revision++;
          next.forEach(file => session.knownPaths.add(file));
          return view(session);
        }
        if (!session.browser) throw new Error('请先导入 class、JAR 或 WAR 文件');
        if (!['children','classes','view','copy-path'].includes(action)) throw new Error('反编译工具仅支持只读查看');
        const request = action === 'children' ? 'browser-children' : action === 'classes' ? 'browser-classes' : action === 'copy-path' ? 'browser-copy-path' : 'browser-view';
        return await engine().request(request, {browserId:session.browser.browserId,nodeId:input.nodeId},progress);
      }
      if (action === 'mode') {
        if (session.kind !== 'war' || !['class','jar'].includes(input.mode)) throw new Error('更新模式不正确');
        if (session.inputMode === input.mode) return view(session);
        await invalidate(session); session.revision++; pushUndo(session,'sources'); session.inputMode = input.mode; session.sources = []; session.sourceInfo = null;
        // Undo only restores valid imports in the same file-type mode.
        session.undo.sources = []; return view(session);
      }
      if (['pick','clear','undo'].includes(action)) {
        const side = input.side;
        if (!['sources','target'].includes(side)) throw new Error('文件区域不正确');
        let next;
        if (action === 'pick') {
          const extensions = session.kind === 'compare' ? ['jar'] : side === 'target' ? [session.kind] : [session.inputMode === 'jar' ? 'jar' : 'class'];
          let files = smokeFiles?.pick?.shift();
          if (!files) {
            const chosen = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), { title: session.kind === 'compare' ? `选择${side === 'sources' ? '左侧' : '右侧'} JAR 包` : side === 'target' ? `选择目标 ${session.kind.toUpperCase()} 包` : '选择待更新文件',
              properties: side === 'sources' && session.kind !== 'compare' ? ['openFile','multiSelections'] : ['openFile'], filters: [{ name: extensions[0].toUpperCase(), extensions }] });
            if (chosen.canceled) return view(session);
            files = chosen.filePaths;
          }
          if (!Array.isArray(files) || !files.length || files.length > 200 || (side === 'target' && files.length !== 1)) throw new Error('请选择有效的文件，单次最多 200 个');
          if (session.kind === 'compare' && files.length !== 1) throw new Error('每侧只能选择一个 JAR 文件');
          if (session.kind === 'compare' && files.some(file => typeof file !== 'string' || path.extname(file).toLowerCase() !== '.jar')) throw new Error('左右两侧都只能选择 .jar 文件，不支持 class、WAR 或其他文件。');
          next = [...new Set(await Promise.all(files.map(file => statFile(file, extensions.map(ext => `.${ext}`)))))];
        } else if (action === 'undo') {
          if (!session.undo[side].length) return view(session);
          next = session.undo[side].at(-1);
          for (const file of next) await statFile(file, session.kind === 'compare' ? ['.jar'] : side === 'target' ? [`.${session.kind}`] : [`.${session.inputMode}`]);
        } else next = [];
        // Validate imports before committing UI history; malformed input never destroys a valid selection.
        const info = next.length ? session.kind === 'compare' ? await engine().request('validate-jar', { path: next[0] }, progress) : side === 'sources' ? await engine().request('analyze-sources', { sources: next }, progress)
          : await engine().request('analyze-target', { path: next[0] }, progress) : null;
        await invalidate(session);
        if (action === 'undo') session.undo[side].pop(); else pushUndo(session,side);
        session[side] = next;
        session.revision++;
        if (side === 'sources') session.sourceInfo = info; else session.targetInfo = info;
        next.forEach(file => session.knownPaths.add(file));
        for (const source of session.sourceInfo?.sources || []) for (const sibling of source.autoSiblings || []) if (sibling.path) session.knownPaths.add(sibling.path);
        return view(session);
      }
      if (session.kind === 'compare') {
        if (action === 'compare') {
          if (!session.sources.length || !session.target.length) throw new Error('请先选择左右两个 JAR 文件');
          await invalidate(session);
          session.comparison = await engine().request('compare-jars', { left:session.sources[0], right:session.target[0] }, progress);
          return session.comparison;
        }
        if (action === 'compare-diff') {
          if (!session.comparison) throw new Error('请先对比两个 JAR 文件');
          return await engine().request('compare-jar-file', { comparisonId:session.comparison.comparisonId, name:input.name }, progress);
        }
        throw new Error('JAR 包对比仅支持只读操作');
      }
      if (action === 'plan') {
        if (!session.sources.length || !session.target.length) throw new Error('请先选择左右两边的文件');
        if (session.sources.includes(session.target[0])) throw new Error('源文件不能与目标包相同');
        await invalidate(session);
        session.plan = await engine().request('plan', { sources: session.sources, target: session.target[0] }, progress);
        return session.plan;
      }
      if (!session.plan) throw new Error('请先生成更新计划');
      if (action === 'select') {
        session.plan = await engine().request('select-candidate', { planId: session.plan.planId, itemId: input.itemId, candidateId: input.candidateId }, progress); return session.plan;
      }
      if (action === 'diff') return await engine().request('diff', { planId: session.plan.planId, itemId: input.itemId }, progress);
      if (action === 'execute') {
        if (!['patched','overwrite'].includes(input.mode)) throw new Error('输出模式不正确');
        const target = session.target[0], extension = path.extname(target);
        const output = input.mode === 'patched' ? target.slice(0,-extension.length) + '.patched' + extension : target;
        const backup = target + '.bak';
        const outputs = input.mode === 'patched' ? [output] : [target,backup];
        if (session.sources.some(file => outputs.includes(file))) throw new Error('输出或备份路径与源文件冲突，请更换源文件位置');
        const alreadyExists = await fs.access(output).then(() => true, () => false);
        if (input.mode === 'overwrite' || alreadyExists) {
          const smokeAllowed = process.argv.includes('--smoke') && smokeFiles?.allowed?.includes(target);
          if (!smokeAllowed) {
            const answer = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), { type: 'warning', title: '确认更新文件',
              message: input.mode === 'overwrite' ? '备份原包后覆盖目标文件？' : '输出新包已存在，确认替换？',
              detail: input.mode === 'overwrite' ? `原包：${target}\n备份：${backup}` : output,
              buttons: ['取消','确认更新'], defaultId: 0, cancelId: 0 });
            if (answer.response !== 1) return null;
          }
        }
        session.result = await engine().request('execute', { planId: session.plan.planId, mode: input.mode }, progress);
        session.plan.executed = true;
        for (const file of [session.result.outputPath,session.result.backupPath]) if (file) session.knownPaths.add(file);
        return session.result;
      }
      throw new Error('不支持的更新操作');
    } finally { session.busy = false; }
  });
}
