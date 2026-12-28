import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = name => process.platform === 'win32' ? `${name}.exe` : name;
const candidates = [process.env.TOOLBOX_BUILD_JDK, process.env.JAVA_HOME, 'D:/JavaSoftware/JDK17/jdk-17.0.14+7'];
let jdk;
for (const candidate of candidates.filter(Boolean)) {
  const result = spawnSync(path.join(candidate, 'bin', exe('javac')), ['-version'], { encoding: 'utf8', windowsHide: true });
  if (result.status === 0 && Number((result.stdout + result.stderr).match(/javac\s+(\d+)/)?.[1]) >= 17) { jdk = candidate; break; }
}
if (!jdk) throw new Error('请通过 TOOLBOX_BUILD_JDK 指定 JDK 17 或更高版本');
const source = path.join(root, 'src/main/archive-update/java/com/flux/codediff');
const output = path.join(root, 'resources/archive-update');
const sources = (await fs.readdir(source)).filter(name => name.endsWith('.java')).sort();
const digest = createHash('sha256');
for (const name of sources) digest.update(await fs.readFile(path.join(source,name)));
const coreName = `toolbox-update-core-${digest.digest('hex').slice(0,12)}.jar`;
const classes = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-update-build-'));
const run = (tool, args) => {
  const result = spawnSync(path.join(jdk, 'bin', exe(tool)), args, { stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) throw new Error(`${tool} 编译失败`);
};
try {
  await fs.mkdir(output, { recursive: true });
  const runtime = path.join(output,'runtime');
  if (!await fs.access(path.join(runtime,'bin',exe('java'))).then(()=>true,()=>false)) {
    const staging = path.join(output,`runtime-build-${Date.now()}`);
    run('jlink',['--add-modules','java.base,java.logging,jdk.jdeps,jdk.unsupported','--strip-debug','--no-man-pages','--no-header-files','--compress=2','--output',staging]);
    await fs.rename(staging,runtime);
  }
  run('javac', ['--release', '17', '-encoding', 'UTF-8', '-d', classes, ...sources.map(name => path.join(source, name))]);
  if (!await fs.access(path.join(output,coreName)).then(()=>true,()=>false))
    run('jar', ['--create', '--file', path.join(output, coreName), '--main-class', 'com.flux.codediff.Main', '-C', classes, '.']);
  await fs.writeFile(path.join(output,'core.json'),JSON.stringify({ jar:coreName },null,2)+'\n');
  console.log('已构建更新工具 Java 核心');
} finally { await fs.rm(classes, { recursive: true, force: true }); }
