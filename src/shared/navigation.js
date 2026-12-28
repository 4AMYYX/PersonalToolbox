import { EXPANDED_PLATFORM_CONFIGS } from '../platforms/expanded-platforms.js';

export function shortcutForOrdinal(ordinal) {
  if (ordinal <= 9) return { label: `Ctrl ${ordinal}`, accelerator: `CmdOrCtrl+${ordinal}` };
  if (ordinal <= 18) return { label: `Ctrl Shift ${ordinal - 9}`, accelerator: `CmdOrCtrl+Shift+${ordinal - 9}` };
  return { label: '', accelerator: undefined };
}
export const NAVIGATION_ITEMS = [
  { id: 'home', label: '首页' }, { id: 'jos-tester', label: '京东 SP-API 平台' },
  { id: 'jd-logistics-cloud', label: '京东物流云平台' },
  ...EXPANDED_PLATFORM_CONFIGS.map((config) => ({ id: config.id, label: config.name })),
  { id: 'json-tool', label: 'JSON格式化' }, { id: 'xml-tool', label: 'XML格式化' }, { id: 'diff-tool', label: '文本对比' },
  { id: 'crypto-encrypt', label: '加密' }, { id: 'crypto-decrypt', label: '解密' },
  { id: 'settings', label: '设置' }
].map((item, index) => ({ ...item, accelerator: shortcutForOrdinal(index + 1).accelerator, shortcutLabel: shortcutForOrdinal(index + 1).label }));
