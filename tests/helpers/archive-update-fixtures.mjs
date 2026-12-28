import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { zipSync, unzipSync, strToU8 } from 'fflate';

export const buildJdk = process.env.TOOLBOX_BUILD_JDK || 'D:/JavaSoftware/JDK17/jdk-17.0.14+7';
export async function prepareUpdateFixtures(root) {
  const fixtures = {};
  for (const version of ['old','new','alternate']) {
    const dir = path.join(root,version); await fs.mkdir(path.join(dir,'classes'),{recursive:true});
    const name = version === 'alternate' ? 'Other' : 'Sample';
    const java = path.join(dir,`${name}.java`);
    const methods = Array.from({length:120},(_,i) => `public String value${i}() { return "${version}-${i}"; }`).join('\n');
    await fs.writeFile(java,`package example.deep; public class ${name} { ${methods} public static class Inner { public int value() { return ${version === 'old' ? 1 : 2}; } } }`);
    const compile = spawnSync(path.join(buildJdk,'bin/javac.exe'),['--release','8','-encoding','UTF-8','-d',path.join(dir,'classes'),java],{encoding:'utf8',windowsHide:true});
    if (compile.status !== 0) throw new Error(compile.stderr || '测试 class 编译失败');
    fixtures[version] = { file:path.join(dir,`classes/example/deep/${name}.class`),inner:path.join(dir,`classes/example/deep/${name}$Inner.class`) };
    const data = await fs.readFile(fixtures[version].file), inner = await fs.readFile(fixtures[version].inner);
    fixtures[version].entries = { [`example/deep/${name}.class`]:data,[`example/deep/${name}$Inner.class`]:inner,'keep/config.txt':strToU8('unchanged') };
  }
  const write = async (name,entries) => { const filename=path.join(root,name); await fs.writeFile(filename,zipSync(entries)); return filename; };
  fixtures.jar = await write('target.jar',fixtures.old.entries);
  fixtures.newJar = await write('target-2.0.jar',fixtures.new.entries);
  fixtures.unmatched = await write('completely-other.jar',fixtures.alternate.entries);
  fixtures.war = await write('target.war',{
    'WEB-INF/lib/target-1.0.jar':zipSync(fixtures.old.entries),
    'WEB-INF/classes/example/deep/Sample.class':fixtures.old.entries['example/deep/Sample.class'],
    'WEB-INF/classes/example/deep/Sample$Inner.class':fixtures.old.entries['example/deep/Sample$Inner.class'],
    'WEB-INF/web.xml':strToU8('<web-app/>'),'keep.txt':strToU8('unchanged') });
  fixtures.emptyWar = await write('empty.war',{'WEB-INF/web.xml':strToU8('<web-app/>')});
  fixtures.signedJar = await write('signed.jar',{...fixtures.old.entries,'META-INF/SIGN.SF':strToU8('test-signature-marker')});
  fixtures.malformed = path.join(root,'bad.class'); await fs.writeFile(fixtures.malformed,'not a class');
  fixtures.renamed = path.join(root,'Renamed.class'); await fs.copyFile(fixtures.new.file,fixtures.renamed);
  fixtures.compareLeft = await write('compare-left.jar',{...fixtures.old.entries,'removed.txt':strToU8('removed'),'changed.txt':strToU8('old config'),'image.bin':new Uint8Array([0,1,2])});
  fixtures.compareRight = await write('compare-right.jar',{...fixtures.new.entries,'added.txt':strToU8('added'),'changed.txt':strToU8('new config'),'image.bin':new Uint8Array([0,1,3])});
  fixtures.invalidJar = path.join(root,'invalid.jar'); await fs.writeFile(fixtures.invalidJar,'not a JAR');
  fixtures.browserWar = await write('browser.war',{'WEB-INF/classes/example/deep/Sample.class':fixtures.old.entries['example/deep/Sample.class'],'WEB-INF/lib/library.jar':zipSync({...fixtures.new.entries,'nested/deeper.jar':zipSync(fixtures.alternate.entries)}),'WEB-INF/web.xml':strToU8('<web-app/>'),'image.bin':new Uint8Array([0,1,2])});
  fixtures.notJava=path.join(root,'not-java.txt');await fs.writeFile(fixtures.notJava,'not a supported import');
  return fixtures;
}
export async function archiveEntries(filename) { return unzipSync(await fs.readFile(filename)); }
