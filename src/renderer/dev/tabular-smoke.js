import { parseCsv } from '../../shared/tabular/csv.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(get, label) {
  for (let i = 0; i < 150; i++) {
    const result = get();
    if (result) return result;
    await sleep(40);
  }
  throw new Error('等待超时 ' + label + ' · ' + (document.querySelector('.tabular-page')?.innerText || '').slice(0, 500));
}
function clickText(text) {
  const button = [...document.querySelectorAll('.tabular-page button')].find(b => b.textContent.trim() === text);
  if (!button) throw new Error('找不到按钮 ' + text);
  button.click();
}

export async function runTabularSmoke({ router, record }) {
  await window.toolbox.smoke.tabularPrepare();
  router.go('res-compare');
  await waitFor(() => document.querySelector('[data-tool="res-compare"]') && document.querySelector('.tabular-page'), 'RES对比');
  const page = document.querySelector('.tabular-page');
  const view = document.querySelector('.view');
  const inset = page.querySelector('.page-head').getBoundingClientRect().left - view.getBoundingClientRect().left;
  record('页面与侧栏保留内边距', inset >= 20, String(inset));
  const panel = page.querySelector('.tabular-import').getBoundingClientRect();
  const zones = [...page.querySelectorAll('.tabular-drop')].map(node => node.getBoundingClientRect());
  const center = page.getBoundingClientRect();
  record('导入区居中且左右等宽', zones.length === 2 && Math.abs(zones[0].width - zones[1].width) < 1
    && Math.abs((panel.left + panel.right) / 2 - (center.left + center.right) / 2) < 2);
  record('左右导入卡片高度适中', zones.length === 2 && zones[0].height >= 190 && zones[0].height <= 240);
  await window.toolbox.smoke.capture('res-import-layout');
  const importPanel = page.querySelector('.tabular-import');
  importPanel.style.width = '500px';
  const narrow = [...page.querySelectorAll('.tabular-drop')].map(node => node.getBoundingClientRect());
  record('窄区块自动上下排列', narrow[1].top > narrow[0].bottom && Math.abs(narrow[0].width - narrow[1].width) < 1);
  importPanel.style.width = '';
  clickText('选择文件');
  await waitFor(() => document.querySelector('[data-file-name]')?.textContent.endsWith('.res'), '左侧导入');
  document.querySelectorAll('.tabular-drop .btn')[1].click();
  await waitFor(() => document.querySelectorAll('.tabular-panel .tabular-scroll').length === 2, '同名表对比');
  record('RES 双包导入与上下表格', document.querySelectorAll('.tabular-tables button').length > 0);
  const grids = [...document.querySelectorAll('.tabular-scroll')];
  grids[0].scrollTop = 40; grids[0].dispatchEvent(new Event('scroll'));
  record('RES 对比同步滚动', grids[0].scrollTop === grids[1].scrollTop);
  document.querySelector('[aria-label="移除左侧文件"]').click();
  await waitFor(() => document.querySelectorAll('.tabular-panel .tabular-scroll').length === 0
    && document.querySelector('[data-file-name]')?.textContent === '拖放文件到这里', '移除左侧文件');
  record('移除 RES 一侧后清除结果', document.querySelector('[data-file-name]')?.textContent === '拖放文件到这里'
    && document.querySelectorAll('.tabular-drop')[1].querySelector('[data-file-name]').textContent.endsWith('.res'));
  document.querySelectorAll('.tabular-drop .btn')[0].click();
  await waitFor(() => document.querySelectorAll('.tabular-panel .tabular-scroll').length === 2, '重新导入左侧文件');

  router.go('res-edit');
  await waitFor(() => document.querySelector('.tabular-page h1')?.textContent === 'RES修改', 'RES修改');
  const single = document.querySelector('.tabular-drop').getBoundingClientRect();
  const singlePanel = document.querySelector('.tabular-import').getBoundingClientRect();
  record('RES修改单文件区居中', Math.abs((single.left + single.right) / 2 - (singlePanel.left + singlePanel.right) / 2) < 2);
  clickText('选择文件');
  const cell = await waitFor(() => document.querySelector('.tabular-table td.is-editable'), '可编辑单元格');
  cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  const input = await waitFor(() => document.querySelector('.tabular-cell-input'), '编辑框');
  input.value = 'SMOKE_EDIT';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await waitFor(() => document.querySelector('[data-edit-status]')?.textContent.includes('1 个'), '修改状态');
  clickText('撤销');
  record('撤销修改', document.querySelector('[data-edit-status]')?.textContent.includes('0 个'));
  clickText('重做');
  record('重做修改', document.querySelector('[data-edit-status]')?.textContent.includes('1 个'));
  router.go('csv-compare');
  await waitFor(() => document.querySelector('.tabular-page h1')?.textContent === 'CSV对比', 'CSV对比');
  clickText('选择文件');
  await waitFor(() => document.querySelector('[data-file-name]')?.textContent.endsWith('.csv'), 'CSV左侧');
  document.querySelectorAll('.tabular-drop .btn')[1].click();
  await waitFor(() => document.querySelectorAll('.tabular-panel .tabular-scroll').length === 2, 'CSV对比表格');
  record('CSV 对比高亮', Boolean(document.querySelector('.tabular-table .is-different')));
  document.querySelector('[aria-label="移除右侧文件"]').click();
  await waitFor(() => document.querySelectorAll('.tabular-panel .tabular-scroll').length === 0, '移除 CSV 右侧');
  record('CSV 对比结果可撤销', document.querySelectorAll('.tabular-drop')[0].querySelector('[data-file-name]').textContent.endsWith('.csv')
    && document.querySelectorAll('.tabular-drop')[1].querySelector('[data-file-name]').textContent === '拖放文件到这里');
  router.go('res-edit');
  await waitFor(() => document.querySelector('.tabular-page h1')?.textContent === 'RES修改', '返回修改');
  record('切换页面保留修改', document.querySelector('[data-edit-status]')?.textContent.includes('1 个'));
  clickText('生成新 RES');
  let verified = false;
  for (let i = 0; i < 100; i++) {
    try { verified = await window.toolbox.smoke.tabularVerify(); } catch { /* file not written yet */ }
    if (verified) break;
    await sleep(50);
  }
  record('生成新包并验证 secret', verified);
  clickText('覆盖原包');
  let overwritten = false;
  for (let i = 0; i < 100; i++) {
    overwritten = await window.toolbox.smoke.tabularVerify(true);
    if (overwritten) break;
    await sleep(50);
  }
  record('备份覆盖原包并验证修改', overwritten);
  document.querySelector('[aria-label="移除待修改文件"]').click();
  await waitFor(() => !document.querySelector('[data-edit-status]'), '移除待修改 RES');
  record('RES修改可移除已导入文件', document.querySelector('.tabular-edit-empty') !== null);
}
