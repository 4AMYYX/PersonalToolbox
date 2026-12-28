/**
 * 文本对比的行处理基础：行尾统一、拆行、比较键、行编码与还原。
 * 全部是纯函数，不依赖 DOM，可直接用 node:test 覆盖。
 */

/** 把 CRLF 与单独的 CR 统一为 LF。 */
export function normalizeEol(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n');
}

/**
 * 拆成行。行尾统一为 LF；末尾单个换行不产生空行，
 * 因此 "a\n" 与 "a" 等价，而 "a\n\n" 比 "a\n" 多一个空行。
 */
export function splitLines(text) {
  const normalized = normalizeEol(text);
  if (normalized === '') return [];
  const lines = normalized.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** 原文使用的换行符：出现 CRLF 记为 '\r\n'，否则 '\n'。 */
export function detectEol(text) {
  return /\r\n/.test(String(text ?? '')) ? '\r\n' : '\n';
}

/** 原文是否以换行结尾，合并与导出时用于还原。 */
export function hasTrailingNewline(text) {
  return /[\r\n]$/.test(String(text ?? ''));
}

/** 空行判定，只用于「忽略空行」选项。 */
export function isBlankLine(line) {
  return String(line ?? '').trim() === '';
}

/**
 * 比较键：只影响差异判定，不改动原文。
 * ignoreTrailingSpace 忽略行尾空白，ignoreCase 忽略大小写，两者可叠加。
 */
export function compareKey(line, options = {}) {
  let key = String(line ?? '');
  if (options.ignoreCase) key = key.toLowerCase();
  if (options.ignoreTrailingSpace) key = key.replace(/[ \t]+$/, '');
  return key;
}

/** 把两侧的比较键映射到共享的整数 id，相同键得到相同 id。 */
export function encodeLines(leftKeys, rightKeys) {
  const ids = new Map();
  const encode = (keys) => {
    const out = new Int32Array(keys.length);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      let id = ids.get(key);
      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
      }
      out[i] = id;
    }
    return out;
  };
  return { leftIds: encode(leftKeys), rightIds: encode(rightKeys) };
}

/** 把行数组还原成文本，保留原文换行符与末尾换行。 */
export function joinLines(lines, options = {}) {
  const eol = options.eol === '\r\n' ? '\r\n' : '\n';
  const body = lines.join(eol);
  if (!options.trailingNewline || lines.length === 0) return body;
  return body + eol;
}
