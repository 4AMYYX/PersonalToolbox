import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

/** A single stdio process, with responses and progress correlated to each request. */
export class UpdateBridge {
  constructor({ java, jar, resources, tempRoot, env = {} }) {
    this.options = { java, jar, resources, tempRoot, env };
    this.pending = new Map(); this.nextId = 0; this.child = null;
  }
  start() {
    if (this.child && this.child.exitCode === null && !this.child.killed) return this.child;
    const { java, jar, resources, tempRoot, env } = this.options;
    const environment = { ...process.env };
    delete environment.CODEDIFF_FAULT_POINT; delete environment.CODEDIFF_FAULT_AFTER_BYTES;
    const child = spawn(java, ['-Xmx768m', '-jar', jar, '--stdio'], { windowsHide: true,
      env: { ...environment, CODEDIFF_CFR_JAR: `${resources}/cfr-0.152.jar`, CODEDIFF_BUNDLED_JDK: `${resources}/runtime`, CODEDIFF_TMP_ROOT: tempRoot, ...env },
      stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    child.stderr.on('data', () => {});
    const fail = error => { for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); } this.pending.clear(); };
    child.on('error', error => fail(new Error(`无法启动更新工具核心：${error.message}`)));
    child.stdin.on('error', error => fail(new Error(`更新核心通信失败：${error.message}`)));
    child.on('exit', () => { if (this.child === child) this.child = null; fail(new Error('更新工具核心已退出，请重新选择文件并生成计划')); });
    const reader = createInterface({ input: child.stdout, crlfDelay: Infinity });
    reader.on('line', line => {
      let message; try { message = JSON.parse(line); } catch { return; }
      const pending = this.pending.get(String(message.id));
      if (!pending) return;
      if (message.event === 'progress') { pending.progress?.(message.message); return; }
      clearTimeout(pending.timer); this.pending.delete(String(message.id));
      if (message.ok) pending.resolve(message.data); else pending.reject(new Error(message.error || '更新操作失败'));
    });
    return child;
  }
  request(command, args = {}, progress) {
    const child = this.start(), id = String(++this.nextId);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill(); }, 600000);
      this.pending.set(id, { resolve, reject, progress, timer });
      child.stdin.write(JSON.stringify({ id, cmd: command, args: { ...args, lang: 'zh-CN' } }) + '\n', error => {
        if (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
      });
    });
  }
  async stop() {
    const child = this.child;
    if (!child || child.exitCode !== null) return;
    child.stdin.end();
    await new Promise(resolve => { const timer = setTimeout(() => { child.kill(); resolve(); }, 3000); child.once('exit', () => { clearTimeout(timer); resolve(); }); });
  }
}
