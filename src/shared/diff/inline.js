/**
 * 修改行的行内差异：把一行拆成 equal / del / ins 片段，供左右两栏分别高亮。
 * 左右两侧的片段拼接后必须等于各自原文。
 */

import { diffIds } from './myers.js';

const DEFAULT_LIMIT = 2000;
const DEFAULT_MAX_D = 400;
const DEFAULT_MAX_OPERATIONS = 200000;

function encodeChars(left, right) {
  const ids = new Map();
  const encode = (text) => {
    const out = new Int32Array(text.length);
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      let id = ids.get(code);
      if (id === undefined) {
        id = ids.size;
        ids.set(code, id);
      }
      out[i] = id;
    }
    return out;
  };
  return { leftIds: encode(left), rightIds: encode(right) };
}

function push(segments, type, text) {
  if (!text) return;
  const last = segments[segments.length - 1];
  if (last && last.type === type) {
    last.text += text;
    return;
  }
  segments.push({ type, text });
}

function sameLine(text) {
  const segment = { type: 'equal', text };
  return { left: [segment], right: [{ type: 'equal', text }] };
}

/**
 * @param {string} left 左侧行原文
 * @param {string} right 右侧行原文
 * @param {{ limit?: number, maxD?: number, maxOperations?: number }} options
 *   limit 超过该长度的行只标出前后缀之间的整段差异，不做逐字符比较
 */
export function inlineSegments(left, right, options = {}) {
  const a = String(left ?? '');
  const b = String(right ?? '');
  if (a === b) return sameLine(a);

  const limit = options.limit ?? DEFAULT_LIMIT;
  const maxPrefix = Math.min(a.length, b.length);
  let prefix = 0;
  while (prefix < maxPrefix && a.charCodeAt(prefix) === b.charCodeAt(prefix)) prefix += 1;

  const maxSuffix = Math.min(a.length - prefix, b.length - prefix);
  let suffix = 0;
  while (suffix < maxSuffix && a.charCodeAt(a.length - 1 - suffix) === b.charCodeAt(b.length - 1 - suffix)) suffix += 1;

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);
  const leftSegments = [];
  const rightSegments = [];

  push(leftSegments, 'equal', a.slice(0, prefix));
  push(rightSegments, 'equal', b.slice(0, prefix));

  if (a.length > limit || b.length > limit) {
    push(leftSegments, 'del', midA);
    push(rightSegments, 'ins', midB);
  } else {
    const { leftIds, rightIds } = encodeChars(midA, midB);
    const { ops } = diffIds(leftIds, rightIds, {
      maxD: options.maxD ?? DEFAULT_MAX_D,
      maxOperations: options.maxOperations ?? DEFAULT_MAX_OPERATIONS
    });
    for (const op of ops) {
      if (op.type === 'equal') {
        const text = midA.slice(op.aStart, op.aEnd);
        push(leftSegments, 'equal', text);
        push(rightSegments, 'equal', text);
      } else if (op.type === 'del') {
        push(leftSegments, 'del', midA.slice(op.aStart, op.aEnd));
      } else {
        push(rightSegments, 'ins', midB.slice(op.bStart, op.bEnd));
      }
    }
  }

  push(leftSegments, 'equal', a.slice(a.length - suffix));
  push(rightSegments, 'equal', b.slice(b.length - suffix));

  return { left: leftSegments, right: rightSegments };
}
