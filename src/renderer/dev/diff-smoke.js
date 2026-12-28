import { sleep } from '../core/format.js';

export async function runDiffSmoke({ router, record }) {
  router.go('diff-tool');
  await sleep(350);
  const page = document.querySelector('.diff-page');
  const wrappers = () => [...page.querySelectorAll('.diff-inline-editor')];
  const editors = () => wrappers().map(node => node.CodeMirror);
  const inputs = () => [...page.querySelectorAll('.diff-source__input')];
  const button = label => [...page.querySelectorAll('.diff-toolbar button')].find(node => node.textContent.includes(label));
  const set = (side, value) => editors()[side].setValue(value);
  const wait = () => sleep(550);
  record('只有两个可编辑对比框', wrappers().length === 2 && editors().every(Boolean) &&
    getComputedStyle(page.querySelector('.diff-source-storage')).display === 'none' && wrappers().every(node => node.getBoundingClientRect().height > 50));
  set(0, '第一行\n第二行');
  await wait();
  record('单侧输入时等待', /自动对比/.test(page.querySelector('.diff-statusbar__text').textContent));
  set(1, '第一行\n第三行\n新增');
  await wait();
  record('两侧原位编辑自动高亮', page.querySelectorAll('.cm-diff-mod').length > 0 &&
    page.querySelectorAll('.cm-diff-add').length > 0 && inputs()[1].value === '第一行\n第三行\n新增');
  record('行号与文本不重叠', wrappers().every(node => {
    const gutter = node.querySelector('.CodeMirror-gutters').getBoundingClientRect();
    const line = node.querySelector('.CodeMirror-line').getBoundingClientRect();
    return gutter.width > 10 && line.left >= gutter.right - 1;
  }));
  await window.toolbox.smoke.capture('diff-inline-editors');
  const right = editors()[1];
  right.focus();
  right.setCursor({ line: 1, ch: 1 });
  right.replaceSelection('中文');
  await wait();
  record('修改保留光标和文本', right.getCursor().line === 1 && right.getValue().includes('中文') &&
    inputs()[1].value === right.getValue());
  button('下一处')?.click();
  record('差异导航可用', /第 1\//.test(page.querySelector('.diff-toolbar__count').textContent));
  const merge = page.querySelector('.diff-hunk-action--right');
  const before = right.getValue();
  merge?.click();
  await wait();
  record('逐块合并写回编辑框', Boolean(merge) && right.getValue() !== before);
  button('撤销')?.click();
  await wait();
  record('撤销恢复编辑框', right.getValue() === before);
  button('重做')?.click();
  await wait();
  record('重做恢复合并', right.getValue() !== before);
  const option = [...page.querySelectorAll('.checkbox')].find(node => node.textContent.includes('仅看差异'));
  set(0, Array.from({ length: 50 }, (_, i) => 'line ' + i).join('\n'));
  set(1, Array.from({ length: 50 }, (_, i) => i === 25 ? 'changed' : 'line ' + i).join('\n'));
  await wait();
  option?.querySelector('input').click();
  await wait();
  record('仅看差异可折叠相同行', page.querySelectorAll('.cm-diff-fold').length > 0);
  page.querySelector('.cm-diff-fold')?.click();
  await wait();
  option?.querySelector('input').click();
  await wait();
  button('交换')?.click();
  await wait();
  record('交换同步到两个编辑框', editors()[0].getValue().includes('changed') && !editors()[1].getValue().includes('changed'));
  const saved = editors().map(editor => editor.getValue());
  page.querySelector('.diff-tab-add')?.click();
  await sleep(200);
  record('新页签独立空白', editors().every(editor => !editor.getValue()));
  page.querySelector('.diff-tab')?.click();
  await sleep(200);
  record('切回页签保留文本', editors().every((editor, i) => editor.getValue() === saved[i]));
  button('全页展开')?.click();
  await sleep(150);
  record('全页展开仍可编辑', page.classList.contains('is-diff-expanded') && wrappers().every(node => node.getBoundingClientRect().height > 50));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await sleep(150);
  record('退出全页展开', !page.classList.contains('is-diff-expanded'));
  set(0, '');
  await wait();
  record('清空一侧后停止对比', page.querySelectorAll('.cm-diff-mod, .cm-diff-add, .cm-diff-del').length === 0);
}
