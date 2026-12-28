import { NAVIGATION_DIRECTORIES } from '../../shared/navigation.js';

/** Directories have children; implementations remain tool leaves with their original manifests. */
export function buildSidebarNavigation(groups) {
  return groups.flatMap((group, index) => {
    const meta = NAVIGATION_DIRECTORIES.find(node => node.label === group.name) || { id: `custom-${index}`, icon: 'folder' };
    const tools = group.items.filter(tool => tool.sidebar !== false).map(tool => ({ kind: 'tool', tool }));
    if (group.name === '工作台') return tools;
    return {
      kind: 'directory', id: meta.id, title: group.name, icon: meta.icon, shortcutLabel: meta.shortcutLabel,
      expanded: false, children: group.name === '接口测试工具' ? [
        { kind: 'directory', id: 'domestic-platform', title: '国内平台物流', icon: 'cloud',
          contentId: 'domestic-platform-links', expanded: false, children: tools },
        { kind: 'directory', id: 'domestic-direct', title: '国内快递直连', icon: 'truck',
          contentId: 'domestic-direct-links', expanded: false, emptyText: '暂无快递公司', children: [] },
        { kind: 'directory', id: 'overseas-platform', title: '海外快递平台', icon: 'globe',
          contentId: 'overseas-platform-links', expanded: false, emptyText: '暂无平台', children: [] }
      ] : tools
    };
  });
}

export function directoryToolIds(node) {
  if (node.kind === 'tool') return [node.tool.id];
  if (node.kind !== 'directory') throw new Error('未知导航节点类型');
  return node.children.flatMap(directoryToolIds);
}
