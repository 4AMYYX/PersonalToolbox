import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return '';
  }
}

const version = String(pkg.version || '0.0.0');
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`[build-info] package.json 里的版本号不合法：${version}`);
  process.exit(1);
}

const commit = git(['rev-parse', '--short=7', 'HEAD']) || 'dev';
// 版本号写入 package.json / package-lock.json 不算源码脏改动，否则发布说明会总是带 (dirty)。
const dirty = Boolean(
  git([
    'status',
    '--porcelain',
    '--untracked-files=no',
    '--',
    '.',
    ':(exclude)package.json',
    ':(exclude)package-lock.json',
    ':(exclude)docs'
  ])
);
const info = {
  version,
  commit,
  dirty,
  builtAt: new Date().toISOString(),
  channel: process.env.BUILD_CHANNEL || (version.includes('-') ? 'beta' : 'stable')
};

fs.mkdirSync(path.join(root, 'src'), { recursive: true });
fs.writeFileSync(path.join(root, 'src', 'build-info.json'), JSON.stringify(info, null, 2) + '\n', 'utf8');

console.log(
  `[build-info] v${info.version} · ${info.commit}${info.dirty ? ' (dirty)' : ''} · ${info.channel} · ${info.builtAt}`
);
