import { app, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { zipSync,unzipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { prepareUpdateFixtures } from '../../../tests/helpers/archive-update-fixtures.mjs';
import { setUpdateSmokeFiles } from './service.js';

export function registerUpdateSmoke() {
  let root, fixtures, state;
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  ipcMain.handle('smoke:update-fixtures',async (_event,input = {}) => {
    if (!fixtures) {
      root = await fs.mkdtemp(path.join(app.getPath('userData'),'archive-update-'));
      fixtures = await prepareUpdateFixtures(root);
      const deep = path.join(root,'很长的目录名称用于验证文件路径自动换行不会横向撑开页面'.repeat(2));
      await fs.mkdir(deep,{recursive:true});
      fixtures.longJar = path.join(deep,'用于检查页面布局的目标文件名称很长但应该保持内容自适应.jar');
      await fs.copyFile(fixtures.jar,fixtures.longJar);
      fixtures.jarBefore = hash(await fs.readFile(fixtures.longJar));
      state = { pick:[], allowed:[fixtures.longJar,fixtures.war,fixtures.emptyWar], revealed:[] };
      setUpdateSmokeFiles(state);
    }
    if (input.pick) state.pick.push(input.pick.map(key => key === 'newClass' ? fixtures.new.file : key === 'otherClass' ? fixtures.alternate.file : fixtures[key]));
    return { jar:fixtures.longJar, war:fixtures.war, source:fixtures.new.file, unmatched:fixtures.unmatched, onlyDecompile:process.argv.includes('--smoke-decompile') };
  });
  ipcMain.handle('smoke:update-verify',async (_event,input = {}) => {
    const target = input.kind === 'war' ? fixtures.war : fixtures.longJar;
    const output = target.replace(/\.(jar|war)$/i, input.overwrite ? '.$1' : '.patched.$1');
    const archive = unzipSync(await fs.readFile(output));
    const source = await fs.readFile(fixtures.new.file);
    const same = bytes => bytes && hash(bytes) === hash(source);
    return {
      originalPreserved: hash(await fs.readFile(fixtures.longJar)) === fixtures.jarBefore,
      jarClassUpdated:same(archive['example/deep/Sample.class']),
      warClassUpdated:same(archive['WEB-INF/classes/example/deep/Sample.class']),
      nestedJarUpdated: input.kind === 'war' && archive['WEB-INF/lib/target-1.0.jar'] ? same(unzipSync(archive['WEB-INF/lib/target-1.0.jar'])['example/deep/Sample.class']) : false,
      added: Boolean(archive['WEB-INF/lib/completely-other.jar']),
      manualReplacement: input.kind === 'war' && archive['WEB-INF/lib/target-1.0.jar'] ? Boolean(unzipSync(archive['WEB-INF/lib/target-1.0.jar'])['example/deep/Other.class']) : false,
      backupExists: await fs.access(target+'.bak').then(()=>true,()=>false),
      revealed:[...state.revealed]
    };
  });
}
