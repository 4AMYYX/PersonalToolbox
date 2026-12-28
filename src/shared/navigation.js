import { EXPANDED_PLATFORM_CONFIGS } from '../platforms/expanded-platforms.js';

export function shortcutForOrdinal(ordinal) {
  if (ordinal >= 1 && ordinal <= 9) return { label: `Ctrl ${ordinal}`, accelerator: `CmdOrCtrl+${ordinal}` };
  return { label: '', accelerator: undefined };
}
export const NAVIGATION_DIRECTORIES = [
  { id: 'group-api', label: '接口测试工具', icon: 'send-horizontal' },
  { id: 'group-text-tools', label: '文本工具', icon: 'folder' },
  { id: 'group-crypto-tools', label: '加解密工具', icon: 'shield' },
  { id: 'group-res-tools', label: 'RES工具', icon: 'archive' },
  { id: 'group-update-tools', label: '更新工具', icon: 'box' },
  { id: 'group-system', label: '环境管理', icon: 'sliders' }
].map((item, index) => ({ ...item, accelerator: shortcutForOrdinal(index + 1).accelerator, shortcutLabel: shortcutForOrdinal(index + 1).label }));
export const NAVIGATION_ITEMS = [
  { id: 'home', label: '首页' }, { id: 'jos-tester', label: '京东 SP-API 平台' },
  { id: 'jd-logistics-cloud', label: '京东物流云平台' },
  ...EXPANDED_PLATFORM_CONFIGS.map((config) => ({ id: config.id, label: config.name })),
  { id: 'json-tool', label: 'JSON格式化' }, { id: 'xml-tool', label: 'XML格式化' }, { id: 'diff-tool', label: '文本对比' },
  { id: 'csv-compare', label: 'CSV对比' },
  { id: 'crypto-encrypt', label: '加密工具' }, { id: 'crypto-decrypt', label: '解密工具' },
  { id: 'res-compare', label: 'RES对比' }, { id: 'res-edit', label: 'RES修改' },
  { id: 'java-decompile', label: '反编译工具' }, { id: 'jar-compare', label: 'JAR 包对比' }, { id: 'update-jar', label: '更新 JAR 包' }, { id: 'update-war', label: '更新 WAR 包' },
  { id: 'environment', label: '环境变量' },
  { id: 'settings', label: '设置' }
];
