import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSidebarNavigation, directoryToolIds } from '../src/renderer/core/navigation-tree.js';
import { NAVIGATION_DIRECTORIES, NAVIGATION_ITEMS, shortcutForOrdinal } from '../src/shared/navigation.js';

test('navigation shortcuts belong only to first-level directories', () => {
  assert.deepEqual(NAVIGATION_DIRECTORIES.slice(0, 4).map(item => item.accelerator), ['CmdOrCtrl+1','CmdOrCtrl+2','CmdOrCtrl+3','CmdOrCtrl+4']);
  assert.equal(NAVIGATION_DIRECTORIES[0].label, '接口测试工具');
  assert.ok(!NAVIGATION_DIRECTORIES.some(item => item.label === '工作台'));
  assert.ok(NAVIGATION_ITEMS.every(item => !item.accelerator && !item.shortcutLabel));
  assert.equal(shortcutForOrdinal(10).accelerator, undefined);
  const [home] = buildSidebarNavigation([{ name: '工作台', items: [{ id: 'home', title: '首页' }] }]);
  assert.equal(home.kind, 'tool'); assert.equal(home.tool.id, 'home');
});
test('a concrete implementation is a leaf even when its manifest contains child configuration', () => {
  const tool = { id: 'json-tool', title: 'JSON格式化', children: { configuration: true } };
  const [group] = buildSidebarNavigation([{ name: '文本工具', items: [tool] }]);
  assert.equal(group.kind, 'directory'); assert.equal(group.expanded, false);
  assert.equal(group.children[0].kind, 'tool'); assert.equal(group.children[0].tool, tool);
  assert.deepEqual(directoryToolIds(group), ['json-tool']);
  const [system] = buildSidebarNavigation([{ name: '环境管理', items: [{ id: 'environment' }, { id: 'settings', sidebar: false }] }]);
  assert.deepEqual(directoryToolIds(system), ['environment']);
});
test('platform directories retain leaf order and empty overseas directory', () => {
  const tools = ['jd-sp','jd-cloud','douyin'].map(id => ({ id }));
  const [group] = buildSidebarNavigation([{ name: '接口测试工具', items: tools }]);
  assert.deepEqual(group.children.map(node => node.title), ['国内平台物流','国内快递直连','海外快递平台']);
  assert.deepEqual(directoryToolIds(group), tools.map(tool => tool.id));
  assert.ok(group.children.every(node => node.kind === 'directory' && !node.expanded && !node.shortcutLabel));
  assert.equal(group.children[1].children.length, 0);
  assert.equal(group.children[2].children.length, 0);
});
test('deep and empty directories remain directories without inventing routes', () => {
  const deep = { kind: 'directory', children: [{ kind: 'directory', children: [] },
    { kind: 'directory', children: [{ kind: 'tool', tool: { id: 'implementation' } }] }] };
  assert.deepEqual(directoryToolIds(deep), ['implementation']);
  assert.throws(() => directoryToolIds({ kind: 'unknown' }), /未知导航节点类型/);
});
