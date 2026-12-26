import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const MAX_SNAPSHOT_BYTES = 128 * 1024 * 1024;
export const MAX_HISTORY_DISK_BYTES = 256 * 1024 * 1024;
const REF = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const validSnapshotRef = (value) => typeof value === 'string' && REF.test(value);

/** Full snapshots live outside settings.json and never fall back to plaintext. */
export class RequestHistoryStore {
  constructor({ directory, available, encrypt, decrypt }) {
    Object.assign(this, { directory, available, encrypt, decrypt });
  }

  file(ref) {
    if (!validSnapshotRef(ref)) throw new Error('历史快照标识无效');
    return path.join(this.directory(), `${ref}.bin`);
  }

  async write(snapshot) {
    if (!await this.available()) throw new Error('系统加密不可用，本次完整历史仅保留在运行内存中');
    if (snapshot?.version !== 1) throw new Error('历史快照格式无效');
    const json = JSON.stringify(snapshot);
    if (Buffer.byteLength(json, 'utf8') > MAX_SNAPSHOT_BYTES) throw new Error('完整历史超过 128 MB，未持久化且未截断；本次仅保留在内存');
    const encrypted = Buffer.from(await this.encrypt(json), 'base64');
    const ref = crypto.randomUUID();
    const file = this.file(ref);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    try {
      await fs.writeFile(temp, encrypted);
      await fs.rename(temp, file);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
    return ref;
  }

  async read(ref) {
    const file = this.file(ref);
    if (!await this.available()) throw new Error('系统加密不可用，无法读取历史快照');
    if ((await fs.stat(file)).size > MAX_SNAPSHOT_BYTES + 1024 * 1024) throw new Error('历史快照文件过大');
    const snapshot = JSON.parse(await this.decrypt((await fs.readFile(file)).toString('base64')));
    if (snapshot?.version !== 1) throw new Error('历史快照格式不受支持');
    return snapshot;
  }

  async size(ref) { return (await fs.stat(this.file(ref))).size; }
  async remove(ref) { await fs.rm(this.file(ref), { force: true }); }
}
