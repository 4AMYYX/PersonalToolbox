/**
 * 文本对比的运行期状态与阈值。
 * 选项持久化到 settings.json；文本内容只保留在渲染进程内存中，不落盘。
 */

import { byteLength, formatBytes } from '../../core/format.js';
import { splitLines } from '../../../shared/diff/index.js';

/** 字符数不超过该值时不必精确测量，字节与行数都远低于软阈值。 */
export const FAST_PATH_CHARS = 100000;
export const SOFT_LIMIT_BYTES = 32 * 1024 * 1024;
export const HARD_LIMIT_BYTES = 64 * 1024 * 1024;
export const SOFT_LIMIT_LINES = 200000;

export const DEFAULT_OPTIONS = Object.freeze({
  ignoreTrailingSpace: false,
  ignoreCase: false,
  ignoreBlankLines: false,
  onlyDiff: false,
  syncScroll: true
});

export function loadOptions(store) {
  const saved = store?.settings?.diffTool;
  const options = { ...DEFAULT_OPTIONS };
  if (saved && typeof saved === 'object') {
    for (const key of Object.keys(DEFAULT_OPTIONS)) {
      if (typeof saved[key] === 'boolean') options[key] = saved[key];
    }
  }
  return options;
}

export function saveOptions(store, options) {
  if (!store?.setSettings) return;
  const patch = {};
  for (const key of Object.keys(DEFAULT_OPTIONS)) patch[key] = Boolean(options[key]);
  store.setSettings({ diffTool: patch });
}

export function measureText(value) {
  const text = String(value ?? '');
  return { bytes: byteLength(text), lines: splitLines(text).length };
}

export function describeText(value) {
  const text = String(value ?? '');
  if (!text) return '空';
  const measure = measureText(text);
  return measure.lines + ' 行 · ' + formatBytes(measure.bytes);
}

/**
 * 超过软阈值改为手动对比，超过硬阈值直接拒绝。
 * 小文本走快速路径，避免每次输入都整段测量。
 */
export function checkLimits(left, right) {
  const leftText = String(left ?? '');
  const rightText = String(right ?? '');
  if (Math.max(leftText.length, rightText.length) <= FAST_PATH_CHARS) return { ok: true };
  const leftMeasure = measureText(leftText);
  const rightMeasure = measureText(rightText);
  const bytes = Math.max(leftMeasure.bytes, rightMeasure.bytes);
  const lines = Math.max(leftMeasure.lines, rightMeasure.lines);
  if (bytes > HARD_LIMIT_BYTES) {
    return { ok: false, hard: true, message: '文本超过 64 MB，无法对比' };
  }
  if (bytes > SOFT_LIMIT_BYTES || lines > SOFT_LIMIT_LINES) {
    return { ok: false, hard: false, message: '文本超过 32 MB 或 20 万行，已改为手动对比' };
  }
  return { ok: true };
}
