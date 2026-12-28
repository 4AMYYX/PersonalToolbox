import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { VARIABLE_NAME } from '../../shared/environment.js';

// The renderer receives names and flags only. Secret values remain encrypted on disk.
export class EnvironmentStore {
  constructor({ file, available, encrypt, decrypt }) {
    Object.assign(this, { file, available, encrypt, decrypt });
    this.data = null;
    this.queue = Promise.resolve();
  }
  async load() {
    if (this.data) return this.data;
    try { this.data = JSON.parse(await fs.readFile(this.file(), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw new Error('环境变量文件读取失败');
      this.data = { active: 'default', environments: [{ id: 'default', name: '默认环境', variables: [] }] };
    }
    return this.data;
  }
  async write(data) {
    const file = this.file();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = file + '.' + randomUUID() + '.tmp';
    await fs.writeFile(temp, JSON.stringify(data), { mode: 0o600 });
    await fs.rename(temp, file);
    this.data = data;
  }
  async snapshot() {
    const data = await this.load();
    return { active: data.active, environments: data.environments.map(e => ({
      id: e.id, name: e.name, variables: e.variables.map(v => ({ name: v.name, secret: v.secret }))
    })) };
  }
  async values() {
    const data = await this.load();
    const env = data.environments.find(e => e.id === data.active);
    const values = new Map();
    for (const v of env?.variables || []) {
      values.set(v.name, { secret: v.secret, value: v.secret ? await this.decrypt(v.value) : v.value });
    }
    return values;
  }
  dispatch(action, input = {}) {
    const run = async () => {
      const current = await this.load();
      if (action === 'list') return this.snapshot();
      if (action === 'reveal') {
        const v = current.environments.find(e => e.id === input.envId)?.variables.find(v => v.name === input.name);
        if (!v) throw new Error('变量不存在');
        return v.secret ? this.decrypt(v.value) : v.value;
      }
      const data = structuredClone(current);
      const env = data.environments.find(e => e.id === input.envId);
      if (action === 'clear') {
        await this.write({ active: 'default', environments: [{ id: 'default', name: '默认环境', variables: [] }] });
        return true;
      }
      if (action === 'select') {
        if (!env) throw new Error('环境不存在');
        data.active = env.id;
      } else if (action === 'save-env') {
        const name = String(input.name || '').trim();
        if (!name || name.length > 60) throw new Error('环境名称需为 1 至 60 个字符');
        if (input.envId && !env) throw new Error('环境不存在');
        if (data.environments.some(e => e.name === name && e.id !== input.envId)) throw new Error('环境名称已存在');
        if (env) env.name = name;
        else {
          if (data.environments.length >= 100) throw new Error('环境数量已达上限');
          const created = { id: randomUUID(), name, variables: [] };
          data.environments.push(created);
          data.active = created.id;
        }
      } else if (action === 'delete-env') {
        if (!env || data.environments.length <= 1) throw new Error('至少保留一个环境');
        data.environments = data.environments.filter(e => e !== env);
        if (data.active === env.id) data.active = data.environments[0].id;
      } else if (action === 'save-var') {
        if (!env || !VARIABLE_NAME.test(input.name || '')) throw new Error('变量名须以字母或下划线开头，仅含字母、数字、下划线、点或短横线');
        const old = env.variables.find(v => v.name === (input.oldName || input.name));
        if (env.variables.some(v => v.name === input.name && v !== old)) throw new Error('变量名已存在');
        if (!old && env.variables.length >= 500) throw new Error('变量数量已达上限');
        const secret = Boolean(input.secret);
        let value;
        if (input.keepValue && old) {
          if (old.secret === secret) value = old.value;
          else value = old.secret ? await this.decrypt(old.value) : old.value;
        } else {
          if (typeof input.value !== 'string' || Buffer.byteLength(input.value) > 1024 * 1024) throw new Error('变量值无效或超过 1 MB');
          value = input.value;
        }
        if (secret && !(input.keepValue && old?.secret)) {
          if (!await this.available()) throw new Error('系统安全存储不可用，无法保存敏感变量');
          value = await this.encrypt(value);
        }
        const item = { name: input.name, secret, value };
        if (old) env.variables.splice(env.variables.indexOf(old), 1, item);
        else env.variables.push(item);
      } else if (action === 'delete-var') {
        if (!env) throw new Error('环境不存在');
        env.variables = env.variables.filter(v => v.name !== input.name);
      } else throw new Error('未知环境操作');
      await this.write(data);
      return this.snapshot();
    };
    const result = this.queue.then(run);
    this.queue = result.catch(() => {});
    return result;
  }
}
