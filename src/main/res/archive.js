import { unzipSync, zipSync, strToU8 } from 'fflate';
import { parseCsv, writeCsv } from '../../shared/tabular/csv.js';
import { resSecret } from './md5-crypt.js';

const MAX_EXPANDED = 128 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export function decodeText(bytes) { return decoder.decode(bytes); }

function unpack(bytes) {
  let total = 0, count = 0;
  const names = new Set();
  return unzipSync(bytes, { filter(file) {
    total += file.originalSize;
    if (++count > 10000 || total > MAX_EXPANDED) throw new Error('压缩包解压大小超出限制');
    if (names.has(file.name) || /(^|[\\/])\.\.([\\/]|$)|^[\\/]|^[a-z]:/i.test(file.name))
      throw new Error('压缩包包含重复或不安全的条目');
    names.add(file.name);
    return true;
  } });
}

export function readRes(bytes) {
  const outer = unpack(bytes);
  if (!outer['adapter.cfg'] || !outer['res.config']) throw new Error('缺少 adapter.cfg 或 res.config');
  const inner = unpack(outer['adapter.cfg']);
  const tables = Object.keys(inner).filter(n => /\.csv$/i.test(n)).sort((a,b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  if (!tables.length) throw new Error('adapter.cfg 中没有 CSV');
  return { outer, inner, tables, config: decodeText(outer['res.config']) };
}

export function buildRes(archive, changes) {
  const inner = { ...archive.inner };
  const grouped = new Map();
  for (const change of changes) {
    if (!archive.tables.includes(change.table)) throw new Error('未知 CSV 表');
    if (!grouped.has(change.table)) grouped.set(change.table, []);
    grouped.get(change.table).push(change);
  }
  for (const [name, edits] of grouped) {
    const doc = parseCsv(decodeText(inner[name]));
    inner[name] = strToU8(writeCsv(doc, edits));
  }
  const adapter = zipSync(inner);
  const secret = resSecret(adapter);
  const config = archive.config;
  if (!/^[ \t]*secret[ \t]*:/im.test(config)) throw new Error('res.config 缺少 secret 字段');
  const updated = config.replace(/^([ \t]*secret[ \t]*:[ \t]*)[^\r\n]*/im, (_, prefix) => prefix + secret);
  const output = zipSync({ ...archive.outer, 'adapter.cfg': adapter, 'res.config': strToU8(updated) });
  const check = readRes(output);
  if (!check.config.includes(secret) || resSecret(check.outer['adapter.cfg']) !== secret)
    throw new Error('RES 打包校验失败');
  return output;
}
