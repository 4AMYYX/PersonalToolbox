// Optional interoperability check using a disposable copy of the legacy utility and fixtures.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readRes, decodeText } from '../src/main/res/archive.js';
import { resSecret } from '../src/main/res/md5-crypt.js';

const source = process.env.RES_JAVA_SOURCE || 'C:/Users/YYYYX/Desktop/test/resTransUtil-code';
const fixtures = process.env.RES_FIXTURE_DIR || 'C:/Users/YYYYX/Desktop/test/diff-res';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'res-interop-'));
const run = (cmd, args) => {
  const result = spawnSync(cmd, args, { encoding: 'utf8', timeout: 60000 });
  if (result.status !== 0) throw new Error(result.error?.message || result.stderr || cmd + ' failed');
};
try {
  const classes = path.join(root, 'classes');
  fs.mkdirSync(classes);
  const cp = [classes, path.join(source, 'lib', '*')].join(path.delimiter);
  const runner = path.join(root, 'CheckRes.java');
  fs.writeFileSync(runner, 'public class CheckRes { public static void main(String[] args) throws Exception { com.yyx.resUnZip.transFile(args[0]); } }');
  run('javac', ['-encoding','UTF-8','-cp',cp,'-d',classes, runner,
    ...['ZipUtils.java','CsvModifier.java','resUnZip.java'].map(n => path.join(source,'src','com','yyx',n))]);
  const fixture = fs.readdirSync(fixtures).filter(n => n.endsWith('.res')).find(n =>
    readRes(fs.readFileSync(path.join(fixtures,n))).tables.includes('TC_TIMER_CUSTOMERMESSAGEID_initData.csv'));
  if (!fixture) throw new Error('没有包含 Java 工具指定 CSV 的样例');
  const bytes = fs.readFileSync(path.join(fixtures, fixture));
  const original = readRes(bytes);
  for (const name of [...Object.keys(original.outer), ...Object.keys(original.inner)]) {
    if (name.includes('..') || /[\\/]/.test(name)) throw new Error('样例包含非平面路径，停止 Java 工具测试');
  }
  const input = path.join(root, 'input.res');
  fs.writeFileSync(input, bytes);
  if (fs.existsSync(path.join(root,'input')) || fs.existsSync(path.join(root,'new'))) throw new Error('临时目录非空');
  run('java', ['-cp',cp,'CheckRes',input]);
  const output = readRes(fs.readFileSync(path.join(root,'new','input.res')));
  const secret = output.config.split(/\r?\n/).find(line => /^\s*secret\s*:/i.test(line))?.split(':').slice(1).join(':').trim();
  if (secret !== resSecret(output.outer['adapter.cfg'])) throw new Error('Java 输出的 secret 与 Node 计算不一致');
  if (decodeText(output.inner['TC_TIMER_CUSTOMERMESSAGEID_initData.csv']) ===
      decodeText(original.inner['TC_TIMER_CUSTOMERMESSAGEID_initData.csv'])) throw new Error('Java 未修改目标 CSV');
  console.log('Java 工具成功处理临时 RES，secret 与 Node 一致，目标 CSV 已改变。');
} finally {
  const resolved = path.resolve(root);
  if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith('res-interop-'))
    throw new Error('临时目录校验失败');
  fs.rmSync(resolved, { recursive: true, force: true });
}
