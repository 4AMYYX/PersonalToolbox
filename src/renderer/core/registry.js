const GROUP_ORDER = new Map([
  ['工作台', 0],
  ['接口测试工具', 10],
  ['文本工具', 20],
  ['加解密工具', 25],
  ['RES工具', 30],
  ['更新工具', 40],
  ['环境管理', 90]
]);

const tools = new Map();

const ID_PATTERN = /^[a-z][a-z0-9-]*$/;

function assertValid(tool) {
  const problems = [];
  if (!tool || typeof tool !== 'object') problems.push('manifest 必须是对象');
  else {
    if (!tool.id || !ID_PATTERN.test(tool.id)) problems.push('id 需为小写字母开头的 kebab-case');
    if (!tool.title) problems.push('缺少 title');
    if (!tool.group) problems.push('缺少 group');
    if (typeof tool.mount !== 'function') problems.push('缺少 mount 函数');
  }
  if (problems.length) {
    throw new Error(`工具注册失败（${tool?.id || 'unknown'}）：${problems.join('，')}`);
  }
}

export function registerTool(tool) {
  assertValid(tool);
  if (tools.has(tool.id)) throw new Error(`工具 id 重复：${tool.id}`);
  const descriptor = { ...tool };
  // Navigation shortcuts belong to first-level directories, never implementations.
  delete descriptor.shortcut;
  delete descriptor.shortcutLabel;
  delete descriptor.accelerator;
  tools.set(tool.id, {
    hidden: false,
    order: 100,
    keywords: [],
    ...descriptor,
    order: Number(tool.order) || 100
  });
}

export function getTool(id) {
  return tools.get(id) || null;
}

export function getAllTools() {
  return Array.from(tools.values()).sort((a, b) => {
    const groupDiff = (GROUP_ORDER.get(a.group) ?? 50) - (GROUP_ORDER.get(b.group) ?? 50);
    if (groupDiff !== 0) return groupDiff;
    if (a.order !== b.order) return a.order - b.order;
    return a.title.localeCompare(b.title, 'zh-CN');
  });
}

export function getVisibleTools() {
  return getAllTools().filter((tool) => !tool.hidden).map(tool => ({ ...tool }));
}

export function getToolGroups() {
  const groups = new Map();
  for (const tool of getVisibleTools()) {
    if (!groups.has(tool.group)) groups.set(tool.group, []);
    groups.get(tool.group).push(tool);
  }
  return Array.from(groups, ([name, items]) => ({ name, items }));
}

export function findTools(query) {
  const keyword = String(query || '').trim().toLowerCase();
  const list = getVisibleTools();
  if (!keyword) return list;
  return list.filter((tool) => {
    const haystack = [tool.title, tool.group, tool.description, ...(tool.keywords || [])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(keyword);
  });
}
