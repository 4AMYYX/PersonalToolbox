import { sleep } from '../core/format.js';

/**
 * 文本对比冒烟。覆盖：入口与挂载、原文区统计、自动对比与差异渲染、行内高亮、
 * 差异统计、上下处导航、忽略选项、仅看差异、虚拟滚动与同步滚动、交换、清空，
 * 以及逐块合并、撤销重做、手动编辑撤销、键盘合并、批量合并的确认与取消。
 * 不点击「复制」与「导出」，避免写入用户剪贴板或弹出原生对话框。
 */
export async function runDiffSmoke({ router, record }) {
  router.go('diff-tool');
  await sleep(300);
  const page = document.querySelector('.diff-page');
  record(
    '文本对比侧栏入口与页面挂载',
    Boolean(document.querySelector('.nav-item[data-tool="diff-tool"]')) && page?.querySelector('h1')?.textContent === '文本对比'
  );

  const inputs = page ? page.querySelectorAll('.diff-source__input') : [];
  record('文本对比原文区两侧输入框', inputs.length === 2);
  if (inputs.length !== 2) return;
  const notice = page.querySelector('.diff-empty-notice');
  const noticeRect = notice.getBoundingClientRect(), panesRect = page.querySelector('.diff-panes').getBoundingClientRect();
  const titleRect = notice.querySelector('strong').getBoundingClientRect();
  const detailRect = notice.querySelector('.empty__detail').getBoundingClientRect();
  record('文本对比空状态图标文字完整且横跨双栏', Boolean(notice.querySelector('.empty__icon svg')) &&
    Math.abs(noticeRect.width - panesRect.width) < 5 && titleRect.bottom <= detailRect.top && detailRect.width > 100,
    JSON.stringify({ noticeWidth: noticeRect.width, panesWidth: panesRect.width, titleBottom: titleRect.bottom, detailTop: detailRect.top }));
  await window.toolbox.smoke.capture('diff-empty-layout');
  const menu = page.querySelector('.diff-menu');
  menu.open = true;
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  record('文本对比菜单点击外部关闭', !menu.open);

  const setSide = (index, value) => {
    inputs[index].value = value;
    inputs[index].dispatchEvent(new Event('input', { bubbles: true }));
  };
  const leftBody = page.querySelector('.diff-pane__body[data-side="left"]');
  const rightBody = page.querySelector('.diff-pane__body[data-side="right"]');
  const panesHost = page.querySelector('.diff-panes');
  const countLabel = page.querySelector('.diff-toolbar__count');
  const statusText = page.querySelector('.diff-statusbar__text');
  const toggleInput = (label) =>
    Array.from(page.querySelectorAll('.checkbox')).find((el) => el.textContent.includes(label))?.querySelector('input');
  const toolbarButton = (text) => Array.from(page.querySelectorAll('.diff-toolbar button')).find((el) => el.textContent.includes(text));
  const modalButton = (text) =>
    Array.from(document.querySelectorAll('.modal-card__actions button')).find((el) => el.textContent.trim() === text);
  const count = (selector) => page.querySelectorAll(selector).length;
  const gutterCount = () => page.querySelectorAll('.diff-hunk-action').length;
  const fireKey = (key, init) =>
    panesHost?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  const status = () => statusText?.textContent || '';

  setSide(0, '第一行\n第二行');
  await sleep(150);
  record('文本对比原文区统计行数', /2 行/.test(page.querySelector('.diff-source__pane .panel__meta')?.textContent || ''));

  const base = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa'];
  const left = base.join('\n');
  const right = base.map((line) => (line === 'beta' ? 'betX' : line)).concat('lambda').join('\n');
  setSide(0, left);
  setSide(1, right);
  await sleep(700);
  record(
    '文本对比自动对比并渲染差异行',
    count('.diff-row--mod') === 2 && count('.diff-row--add') === 1 && count('.diff-row--empty') === 1,
    'mod=' + count('.diff-row--mod') + ' add=' + count('.diff-row--add') + ' empty=' + count('.diff-row--empty')
  );
  record('文本对比行内高亮', count('.diff-inline') === 2, String(count('.diff-inline')));
  record('文本对比差异统计', /新增 1/.test(status()) && /修改 1/.test(status()) && /共 2 处/.test(status()), status());
  record('文本对比导航初始计数', /共 2 处/.test(countLabel?.textContent || ''), countLabel?.textContent || '');

  toolbarButton('下一处')?.click();
  await sleep(150);
  const firstLabel = countLabel?.textContent || '';
  toolbarButton('下一处')?.click();
  await sleep(150);
  const secondLabel = countLabel?.textContent || '';
  record(
    '文本对比上下处导航',
    /第 1\/2 处/.test(firstLabel) && /第 2\/2 处/.test(secondLabel) && count('.diff-row.is-current') >= 1,
    firstLabel + ' → ' + secondLabel
  );

  const ignoreTrailing = toggleInput('忽略行尾空白');
  setSide(0, 'a  \nb');
  setSide(1, 'a\nb');
  await sleep(700);
  const strictMod = count('.diff-row--mod');
  ignoreTrailing?.click();
  await sleep(700);
  record(
    '文本对比忽略行尾空白',
    strictMod === 2 && count('.diff-row--mod') === 0 && /内容相同/.test(status()),
    'strict=' + strictMod + ' loose=' + count('.diff-row--mod')
  );
  ignoreTrailing?.click();
  await sleep(500);

  setSide(0, left);
  setSide(1, right);
  await sleep(700);
  const onlyDiff = toggleInput('仅看差异');
  onlyDiff?.click();
  await sleep(300);
  const folded = count('.diff-row--fold');
  record('文本对比仅看差异折叠无差异行', folded === 2 && count('.diff-row--mod') === 2, 'fold=' + folded);
  page.querySelector('.diff-row--fold')?.click();
  await sleep(200);
  record('文本对比折叠占位可展开', count('.diff-row--fold') === 0 && count('.diff-row') > 4, 'rows=' + count('.diff-row'));
  onlyDiff?.click();
  await sleep(200);

  const bigLeft = Array.from({ length: 400 }, (_, index) => 'line ' + index).join('\n');
  const bigRight = Array.from({ length: 400 }, (_, index) => (index === 200 ? 'line 200 changed' : 'line ' + index)).join('\n');
  setSide(0, bigLeft);
  setSide(1, bigRight);
  await sleep(900);
  const rendered = count('.diff-row');
  record(
    '文本对比虚拟滚动只渲染可见行',
    rendered > 0 && rendered < 200 && leftBody.scrollHeight > leftBody.clientHeight,
    'rendered=' + rendered + ' scrollHeight=' + leftBody.scrollHeight + ' clientHeight=' + leftBody.clientHeight
  );
  leftBody.scrollTop = 600;
  await sleep(250);
  record(
    '文本对比同步滚动',
    Math.abs(rightBody.scrollTop - leftBody.scrollTop) < 1 && rightBody.scrollTop > 0,
    'left=' + leftBody.scrollTop + ' right=' + rightBody.scrollTop
  );

  toolbarButton('交换')?.click();
  await sleep(500);
  record('文本对比交换左右', inputs[0].value === bigRight && inputs[1].value === bigLeft);

  // ---------- 合并编辑 ----------
  const mergeLeft = 'alpha\nbeta\ngamma\ndelta';
  const mergeRight = 'alpha\nBETA\ngamma\nDELTA';
  const mergedOnce = 'alpha\nbeta\ngamma\nDELTA';
  setSide(0, mergeLeft);
  setSide(1, mergeRight);
  await sleep(700);
  record('文本对比中缝出现逐块合并按钮', gutterCount() === 4, String(gutterCount()));

  page.querySelectorAll('.diff-hunk-action')[0]?.click();
  await sleep(600);
  record(
    '文本对比逐块合并左→右',
    inputs[1].value === mergedOnce && gutterCount() === 2 && /可撤销/.test(status()) && /右侧已修改/.test(status()),
    inputs[1].value + ' | ' + status()
  );

  toolbarButton('撤销')?.click();
  await sleep(500);
  record('文本对比撤销合并', inputs[1].value === mergeRight && gutterCount() === 4, inputs[1].value);

  toolbarButton('重做')?.click();
  await sleep(500);
  record('文本对比重做合并', inputs[1].value === mergedOnce && gutterCount() === 2, inputs[1].value);

  setSide(1, mergedOnce + '\nmanual');
  await sleep(600);
  toolbarButton('撤销')?.click();
  await sleep(500);
  record('文本对比手动编辑可撤销', inputs[1].value === mergedOnce, inputs[1].value);
  toolbarButton('撤销')?.click();
  await sleep(500);
  record('文本对比撤销回到合并前', inputs[1].value === mergeRight && inputs[0].value === mergeLeft, inputs[1].value);

  toolbarButton('下一处')?.click();
  await sleep(200);
  fireKey('ArrowRight', { altKey: true });
  await sleep(600);
  record('文本对比键盘 Alt+→ 合并当前块', inputs[1].value === mergedOnce && gutterCount() === 2, inputs[1].value);

  toolbarButton('全部右→左')?.click();
  await sleep(250);
  const cancelButton = modalButton('取消');
  record('文本对比批量合并弹出确认框', Boolean(cancelButton));
  cancelButton?.click();
  await sleep(500);
  record(
    '文本对比批量合并取消不改动',
    inputs[0].value === mergeLeft && inputs[1].value === mergedOnce,
    inputs[0].value + ' | ' + inputs[1].value
  );

  toolbarButton('全部左→右')?.click();
  await sleep(250);
  const confirmButton = modalButton('全部覆盖');
  confirmButton?.click();
  await sleep(700);
  record(
    '文本对比批量合并左→右',
    inputs[1].value === mergeLeft && gutterCount() === 0 && /内容相同/.test(status()),
    inputs[1].value + ' | ' + status()
  );

  toolbarButton('撤销')?.click();
  await sleep(500);
  record('文本对比批量合并可撤销', inputs[1].value === mergedOnce && gutterCount() === 2, inputs[1].value);

  // ---------- 换行符与清空 ----------
  setSide(0, 'a\r\nb');
  setSide(1, 'a\nb');
  await sleep(600);
  record(
    '文本对比换行符差异不算差异',
    /内容相同/.test(status()) && count('.diff-row--mod') === 0,
    status()
  );

  setSide(0, '');
  setSide(1, '');
  await sleep(600);
  record(
    '文本对比清空后回到等待状态',
    /尚未对比/.test(status()) && count('.diff-row') === 0,
    status()
  );

  setSide(0, '第一页左侧'); setSide(1, '第一页右侧');
  document.querySelector('.diff-tab-add')?.click();
  const secondInputs = document.querySelectorAll('.diff-page .diff-source__input');
  record('文本对比新增页签独立为空', secondInputs.length === 2 && !secondInputs[0].value && document.querySelectorAll('.diff-tab').length === 2);
  secondInputs[0].value = '第二页'; secondInputs[0].dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelectorAll('.diff-tab')[0]?.click();
  record('文本对比切换页签保留原文', inputs[0].value === '第一页左侧' && inputs[1].value === '第一页右侧');
  toolbarButton('全页展开')?.click();
  record('文本对比全页展开隐藏标题页签和原文', page.classList.contains('is-diff-expanded') &&
    getComputedStyle(page.querySelector('.diff-source')).display === 'none' && getComputedStyle(page.querySelector('.diff-tabs')).display === 'none');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  record('文本对比 Esc退出全页展开', !page.classList.contains('is-diff-expanded') && inputs[0].value === '第一页左侧');
  document.querySelectorAll('.diff-tab')[1]?.click();
  record('文本对比第二页数据独立保留', document.querySelector('.diff-source__input')?.value === '第二页');
  document.querySelectorAll('.diff-tab-close')[1]?.click(); await sleep(200);
  modalButton('关闭页签')?.click(); await sleep(200);
  record('文本对比关闭页签恢复前一页', document.querySelectorAll('.diff-tab').length === 1 && inputs[0].isConnected);
}
