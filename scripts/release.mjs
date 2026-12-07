/**
 * 一键发版：升版本 → 测试 → 构建 → 生成发布说明与校验和。
 *
 *   npm run release -- patch
 *   npm run release -- minor --skip-smoke
 *   npm run release -- 1.2.0 --skip-tests --skip-smoke
 *
 * 产物（release/）：
 *   PersonalToolbox-Setup-<version>.exe
 *   PersonalToolbox-<version>-Portable.exe
 *   RELEASE-<version>.md
 *   SHA256SUMS.txt
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bumpVersion, parseVersion } from './lib/version.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flags = args.filter((item) => item.startsWith('--'));
const positional = args.filter((item) => !item.startsWith('--'));
const bumpType = positional[0] || 'patch';
const skipTests = flags.includes('--skip-tests');
const skipSmoke = flags.includes('--skip-smoke');
const skipBuild = flags.includes('--skip-build');

const packagePath = path.join(root, 'package.json');
const lockPath = path.join(root, 'package-lock.json');
const originalPackage = fs.readFileSync(packagePath, 'utf8');
const originalLock = fs.existsSync(lockPath) ? fs.readFileSync(lockPath, 'utf8') : null;
const pkg = JSON.parse(originalPackage);
const nextVersion = bumpVersion(pkg.version, bumpType);
parseVersion(nextVersion);

console.log('');
console.log(`  个人工具箱发版：v${pkg.version} → v${nextVersion}`);
console.log(`  跳过：${[skipTests && '测试', skipSmoke && '冒烟', skipBuild && '构建'].filter(Boolean).join('、') || '无'}`);
console.log('');

function run(label, command, commandArgs) {
  console.log(`\n▶ ${label}`);
  console.log(`  $ ${command} ${commandArgs.join(' ')}`);
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${label}失败（退出码 ${result.status}）`);
}

function writeVersion(version) {
  const nextPkg = { ...pkg, version };
  fs.writeFileSync(packagePath, JSON.stringify(nextPkg, null, 2) + '\n', 'utf8');

  if (originalLock) {
    const lock = JSON.parse(originalLock);
    lock.version = version;
    if (lock.packages && lock.packages['']) lock.packages[''].version = version;
    fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8');
  }
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

const startedAt = Date.now();

try {
  if (!skipTests) run('单元测试', 'npm', ['test']);
  if (!skipSmoke) run('Electron 冒烟测试', 'npm', ['run', 'smoke']);

  console.log(`\n▶ 写入版本号 v${nextVersion}`);
  writeVersion(nextVersion);
  run('生成构建信息', 'node', ['scripts/build-info.mjs']);
  if (!skipBuild) run('构建 Windows 安装包', 'npx', ['electron-builder', '--win']);

  const releaseDir = path.join(root, 'release');
  const artifacts = fs.existsSync(releaseDir)
    ? fs
        .readdirSync(releaseDir)
        .filter(
          (name) =>
            new RegExp(`^PersonalToolbox-(Setup-)?${nextVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*\\.exe$`, 'i').test(
              name
            )
        )
        .sort()
        .map((name) => {
          const file = path.join(releaseDir, name);
          return { name, file, size: fs.statSync(file).size };
        })
    : [];

  if (!skipBuild && artifacts.length === 0) {
    throw new Error('构建完成但没有找到 exe 产物');
  }

  const buildInfo = JSON.parse(fs.readFileSync(path.join(root, 'src', 'build-info.json'), 'utf8'));
  const lines = [
    `# 个人工具箱 v${nextVersion}`,
    '',
    `- 版本：v${nextVersion}`,
    `- 构建时间：${buildInfo.builtAt}`,
    `- Commit：${buildInfo.commit}${buildInfo.dirty ? ' (dirty)' : ''}`,
    `- 通道：${buildInfo.channel}`,
    `- 构建耗时：${Math.round((Date.now() - startedAt) / 1000)} 秒`,
    '',
    '## 安装包',
    '',
    '| 文件 | 大小 | SHA-256 |',
    '| --- | ---: | --- |'
  ];

  const checksums = [];
  for (const artifact of artifacts) {
    const sha256 = await hashFile(artifact.file);
    checksums.push(`${sha256}  ${artifact.name}`);
    lines.push(`| ${artifact.name} | ${(artifact.size / 1024 / 1024).toFixed(1)} MB | \`${sha256}\` |`);
  }

  if (!artifacts.length) {
    lines.push('| （本次跳过构建，无产物） | — | — |');
  }

  lines.push(
    '',
    '## 安装说明',
    '',
    '1. 双击 `PersonalToolbox-Setup-' + nextVersion + '.exe` 按向导安装（默认安装到当前用户目录，无需管理员权限）。',
    '2. 或直接运行 `PersonalToolbox-' + nextVersion + '-Portable.exe`（免安装，启动稍慢）。',
    '3. 安装包未做代码签名，Windows SmartScreen 可能提示「未知发布者」，选择「更多信息 → 仍要运行」即可。',
    '',
    '## 校验',
    '',
    '```powershell',
    'Get-FileHash .\\PersonalToolbox-Setup-' + nextVersion + '.exe -Algorithm SHA256',
    '```',
    ''
  );

  const notesPath = path.join(releaseDir, `RELEASE-${nextVersion}.md`);
  fs.writeFileSync(notesPath, lines.join('\n'), 'utf8');
  fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), checksums.join('\n') + '\n', 'utf8');

  console.log('');
  console.log(`✅ 发版完成：v${nextVersion}`);
  for (const artifact of artifacts) console.log(`   ${artifact.name}  (${(artifact.size / 1024 / 1024).toFixed(1)} MB)`);
  console.log(`   ${path.relative(root, notesPath)}`);
  console.log('');
  console.log('下一步（提交并打 tag 后推送，GitHub Actions 会用 tag 再构建一次）：');
  console.log('  git add -A');
  console.log(`  git commit -m "release: v${nextVersion}"`);
  console.log(`  git tag -a v${nextVersion} -m "个人工具箱 v${nextVersion}"`);
  console.log('  git push origin main --tags');
  console.log('');
} catch (error) {
  console.error('');
  console.error('❌ 发版失败：' + (error?.message || error));
  console.error('   正在回滚 package.json / package-lock.json ...');
  fs.writeFileSync(packagePath, originalPackage, 'utf8');
  if (originalLock) fs.writeFileSync(lockPath, originalLock, 'utf8');
  try {
    spawnSync('node', ['scripts/build-info.mjs'], { cwd: root, stdio: 'ignore' });
  } catch {
    /* 忽略 */
  }
  process.exit(1);
}
