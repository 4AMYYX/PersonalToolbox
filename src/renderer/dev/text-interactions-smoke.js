import { sleep } from '../core/format.js';
import { getVisibleTools } from '../core/registry.js';
import { setTheme } from '../core/theme.js';
import { confirmDialog } from '../core/modal.js';

/** Real Electron key and IME input exercises focus/caret behavior, beyond synthetic event checks. */
export async function runTextInteractionsSmoke({ router, record }) {
  const check = (name, ok, detail = '') => record(`文本查找与字段复制 · ${name}`, ok, detail);
  const edit = async (text) => { await window.toolbox.smoke.textInput({ type: 'text', text }); await sleep(60); };
  const key = async (key, modifiers = []) => { await window.toolbox.smoke.textInput({ type: 'key', key, modifiers }); await sleep(60); };
  const go = async id => {
    router.go(id);
    for (let attempt = 0; attempt < 160; attempt++) {
      if (router.currentId() === id && document.querySelector(`.view[data-tool="${id}"]`)) break;
      await sleep(25);
    }
    await sleep(120);
  };
  const setValue = (input, text) => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); };
  const focusEnd = input => { input.focus(); const pos = input.value.indexOf('alpha') + 5; input.setSelectionRange(pos, pos); return pos; };

  for (const id of ['json-tool', 'xml-tool', 'diff-tool']) {
    await go(id);
    const page = document.querySelector(id === 'diff-tool' ? '.diff-session' : id === 'xml-tool' ? '.xml-page' : '.json-page');
    if (id === 'diff-tool' && page?.querySelector('.diff-inline-editor')?.CodeMirror) {
      const editors = [...page.querySelectorAll('.diff-inline-editor')].map(node => node.CodeMirror);
      const left = editors[0], right = editors[1];
      left.setValue('alpha alpha\nleft'); right.setValue('alpha beta\nright'); await sleep(450);
      const bar = page.querySelector('.text-find'), query = bar.querySelector('input');
      left.focus(); left.setCursor({ line: 0, ch: 5 }); await key('f');
      check('diff原位编辑器普通f输入不触发查找', left.getValue() === 'alphaf alpha\nleft' && bar.hidden && left.hasFocus());
      const original = left.getValue(), caret = left.getCursor();
      await key('f', ['control']); await edit('alpha');
      check('diff原位编辑器CtrlF不改文本不抢查找焦点', query.value === 'alpha' && document.activeElement === query && left.getValue() === original);
      const first = bar.querySelector('.text-find__count').textContent;
      check('diff查找覆盖两个编辑器全文', first === '1 / 3' && page.querySelectorAll('mark').length === 0);
      await key('Enter'); check('diff查找下一项不聚焦编辑器', bar.querySelector('.text-find__count').textContent !== first && document.activeElement === query);
      await key('Enter', ['shift']); check('diff查找上一项', bar.querySelector('.text-find__count').textContent === first);
      await key('f', ['control']); await window.toolbox.smoke.textInput({ type: 'composition' }); await edit('中文');
      check('diff查找框中文组合输入不改编辑器', query.value.includes('中文') && left.getValue() === original && document.activeElement === query);
      await key('a', ['control']); await edit('alpha'); await window.toolbox.smoke.capture('text-find-diff-tool');
      await key('Escape');
      check('diff退出查找恢复编辑器原始光标而非替换匹配项', bar.hidden && left.hasFocus() && left.getCursor().line === caret.line && left.getCursor().ch === caret.ch);
      await edit('中文');
      check('diff查找关闭后正常在原光标插入中文', left.getValue() === original.slice(0,6)+'中文'+original.slice(6) && left.getCursor().ch === 8);
      const beforeUndo = left.getValue(); await key('z', ['control']);
      check('diff编辑器撤销仍可用', left.getValue() !== beforeUndo);
      left.setValue(original); await sleep(450); left.focus(); left.setCursor({ line: 0, ch: 3 });
      await key('f', ['control']); await key('a', ['control']); await edit('alpha');
      left.focus(); left.setCursor({ line: 0, ch: 3 }); await edit('输入'); await sleep(400);
      check('diff查找打开时继续编辑不抢焦点不移光标', left.hasFocus() && left.getValue() === original.slice(0,3)+'输入'+original.slice(3) && left.getCursor().ch === 5);
      const beforeIme = left.getValue(), imePos = left.indexFromPos(left.getCursor());
      await window.toolbox.smoke.textInput({ type: 'composition' }); await edit('中文'); await sleep(100);
      check('diff查找打开时编辑器中文组合输入正常', left.hasFocus() && left.getValue() === beforeIme.slice(0,imePos)+'中文'+beforeIme.slice(imePos));
      const paste = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true }); left.getInputField().dispatchEvent(paste);
      check('diff查找未拦截编辑器粘贴快捷键', !paste.defaultPrevented);
      await key('Escape');
      const many = Array.from({ length: 1200 }, (_,i) => `same line ${i}`).join('\n')+'\nneedleEnd';
      left.setValue(many); right.setValue(many); await sleep(500);
      const onlyDiff = [...page.querySelectorAll('.checkbox')].find(label => label.textContent.includes('仅看差异'))?.querySelector('input');
      if (onlyDiff && !onlyDiff.checked) onlyDiff.click();
      [...page.querySelectorAll('button')].find(button => button.textContent.includes('全页展开')).click();
      await key('f', ['control']); await key('a', ['control']); await edit('needleEnd');
      check('diff新编辑器展开及折叠视图可定位远端匹配', bar.querySelector('.text-find__count').textContent === '1 / 2'
        && page.querySelector('.CodeMirror-code').textContent.includes('needleEnd') && document.activeElement === query);
      await key('Escape'); [...page.querySelectorAll('button')].find(button => button.textContent.includes('退出展开')).click();
      await key('f', ['control']); await key('a', ['control']); await edit('needleEnd');
      document.querySelector('[aria-label="新增对比"]').click(); await sleep(120);
      const newPage = document.querySelector('.diff-session'); await key('f', ['control']); await edit('needleEnd');
      check('diff新编辑器多页签查找隔离', newPage !== page && newPage.querySelector('.text-find__count').textContent === '0 / 0');
      document.querySelector('[role="tab"][aria-controls="diff-panel-1"]').click(); await sleep(100);
      check('diff切回页签保留文本和查找词', page.isConnected && left.getValue() === many && query.value === 'needleEnd');
      await go('home'); await key('f'); check('diff离开后原查找不拦截', !page.isConnected);
      await go(id); query.focus(); await key('Escape');
      continue;
    }
    if (id === 'diff-tool' && page?.querySelector('.diff-source-storage')) {
      const sources = page.querySelectorAll('.diff-source__input');
      setValue(sources[0], 'alpha alpha\nleft'); setValue(sources[1], 'alpha beta\nright'); await sleep(450);
      const editor = page.querySelector('.diff-inline-editor').CodeMirror;
      const bar = page.querySelector('.text-find'), query = bar.querySelector('input');
      editor.focus(); editor.setCursor({ line: 0, ch: 5 });
      await key('f');
      check('diff双栏直接输入不触发查找', editor.getValue().startsWith('alphaf') && bar.hidden);
      await key('f', ['control']); await edit('alpha');
      check('diff查找覆盖两侧全文', !bar.hidden && document.activeElement === query && /1 \/ 3/.test(bar.querySelector('.text-find__count').textContent));
      await key('Enter'); await key('Enter', ['shift']);
      check('diff查找导航保持查找焦点', document.activeElement === query);
      await key('Escape');
      editor.focus(); editor.setCursor({ line: 0, ch: 2 });
      const before = editor.getValue();
      await window.toolbox.smoke.textInput({ type: 'composition' }); await edit('中文'); await sleep(450);
      check('diff对比框中文组合输入', editor.getValue() === before.slice(0, 2) + '中文' + before.slice(2) && sources[0].value === editor.getValue());
      const many = Array.from({ length: 1200 }, (_, i) => 'same line ' + i).join('\n') + '\nneedleEnd';
      setValue(sources[0], many); setValue(sources[1], many); await sleep(450);
      const onlyDiff = [...page.querySelectorAll('.checkbox')].find(label => label.textContent.includes('仅看差异'))?.querySelector('input');
      if (onlyDiff && !onlyDiff.checked) onlyDiff.click();
      await key('f', ['control']); await key('a', ['control']); await edit('needleEnd');
      check('diff查找可定位折叠远端行', bar.querySelector('.text-find__count').textContent === '1 / 2' && document.activeElement === query);
      await key('Escape');
      document.querySelector('[aria-label="新增对比"]').click(); await sleep(100);
      const newPage = document.querySelector('.diff-session');
      await key('f', ['control']); await edit('needleEnd');
      check('diff新页签查找隔离', newPage !== page && newPage.querySelector('.text-find__count').textContent === '0 / 0');
      document.querySelector('[role="tab"][aria-controls="diff-panel-1"]').click(); await sleep(100);
      check('diff切回保留原文和查找', page.isConnected && sources[0].value === many && query.value === 'needleEnd');
      await go('home'); await key('f'); check('diff离开后旧查找不拦截', !page.isConnected);
      await go(id); query.focus(); await key('Escape');
      continue;
    }
    const input = page.querySelector('textarea');
    const sample = id === 'json-tool' ? '{"probe":"alpha alpha"}' : id === 'xml-tool' ? '<probe>alpha alpha</probe>' : 'alpha alpha\nsecond line';
    setValue(input, sample);
    if (id === 'diff-tool') setValue(page.querySelectorAll('textarea')[1], 'alpha other\nsecond line');
    await sleep(400);
    const bar = page.querySelector('.text-find'), query = bar.querySelector('input');
    check(`${id} 初始查找栏关闭`, bar.hidden);
    let pos = focusEnd(input);
    await key('f');
    check(`${id} 普通f原生输入不触发查找`, input.value === sample.slice(0,pos)+'f'+sample.slice(pos) && bar.hidden && document.activeElement === input);
    const original = input.value;
    const caret = input.selectionStart;
    await key('f', ['control','alt']);
    check(`${id} CtrlAltF不抢焦点`, bar.hidden && document.activeElement === input);
    await key('f', ['control']);
    check(`${id} 原生CtrlF只打开当前查找并聚焦`, !bar.hidden && document.activeElement === query && document.querySelectorAll('.text-find:not([hidden])').length === 1);
    await edit('alpha');
    check(`${id} 查找输入不改报文且焦点稳定`, input.value === original && document.activeElement === query && query.value === 'alpha');
    check(`${id} 查找有计数高亮且无mark改写`, /1 \/ [1-9]/.test(bar.querySelector('.text-find__count').textContent)
      && CSS.highlights.size > 0 && page.querySelectorAll('mark').length === 0);
    const first = bar.querySelector('.text-find__count').textContent;
    await key('Enter');
    check(`${id} Enter下一个保持查找焦点`, bar.querySelector('.text-find__count').textContent !== first && document.activeElement === query);
    await key('Enter', ['shift']);
    check(`${id} ShiftEnter返回上一个`, bar.querySelector('.text-find__count').textContent === first);
    await key('f', ['control']);
    check(`${id} 重复CtrlF选中查找词`, query.selectionStart === 0 && query.selectionEnd === query.value.length && input.value === original);
    await window.toolbox.smoke.textInput({ type: 'composition' }); await sleep(60);
    const imeEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true });
    query.dispatchEvent(imeEvent);
    check(`${id} 中文组合输入Enter不被查找拦截`, !imeEvent.defaultPrevented && document.activeElement === query);
    await edit('中文');
    check(`${id} 中文查找提交不改原文`, query.value.includes('中文') && input.value === original && document.activeElement === query);
    await key('a', ['control']); await edit('alpha');
    await window.toolbox.smoke.capture(`text-find-${id}`);
    await key('Escape');
    check(`${id} Esc关闭并恢复编辑焦点光标`, bar.hidden && document.activeElement === input && input.selectionStart === caret && input.selectionEnd === caret && input.value === original);
    await edit('中文');
    check(`${id} 关闭查找后中文正常插入`, input.value === original.slice(0,caret)+'中文'+original.slice(caret) && input.selectionStart === caret+2);
    await key('z', ['control']);
    check(`${id} 原生撤销仍可用`, input.value === original);

    // Keep find open while editing the source: refresh must not focus, select, or replace the source.
    await key('f', ['control']); await key('a', ['control']); await edit('alpha');
    pos = focusEnd(input); await edit('输入');
    await sleep(400);
    check(`${id} 查找打开时编辑原文不抢焦点不移光标`, document.activeElement === input && input.selectionStart === pos+2 && input.selectionEnd === pos+2
      && input.value.slice(pos,pos+2) === '输入');
    const beforeIme = input.value, imeStart = input.selectionStart;
    await window.toolbox.smoke.textInput({ type: 'composition' }); await edit('中文'); await sleep(100);
    check(`${id} 查找打开时编辑器真实中文组合输入正常`, input.value === beforeIme.slice(0,imeStart)+'中文'+beforeIme.slice(imeStart)
      && document.activeElement === input && input.selectionStart === imeStart+2);
    const pasteShortcut = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true });
    input.dispatchEvent(pasteShortcut);
    check(`${id} 查找不拦截编辑器CtrlV`, !pasteShortcut.defaultPrevented && document.activeElement === input);
    const composingShortcut = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true });
    input.dispatchEvent(composingShortcut);
    check(`${id} 编辑器组合输入快捷键不被处理`, !composingShortcut.defaultPrevented && document.activeElement === input);
    await key('Escape');
    check(`${id} 编辑区Esc仅关闭查找且保留新光标`, bar.hidden && document.activeElement === input && input.selectionStart === imeStart+2);
    await key('f', ['control']); await key('a', ['control']); await edit('no-match-xyz');
    check(`${id} 无匹配禁用导航`, bar.querySelector('.text-find__count').textContent === '0 / 0' && bar.querySelector('[aria-label="下一个匹配"]').disabled);
    const beforeRoute = input.value;
    await go('home');
    await key('f');
    check(`${id} 离开工具后旧查找不拦截`, !page.isConnected && !document.querySelector('.text-find:not([hidden])'));
    await go(id);
    check(`${id} 返回工具保持报文与查找词`, page.isConnected && input.value === beforeRoute && query.value === 'no-match-xyz');
    query.focus(); await key('a', ['control']); await edit('alpha');
    if (id === 'diff-tool') {
      await key('Escape');
      const many = Array.from({ length: 1200 }, (_,i) => `same line ${i}`).join('\n')+'\nneedleEnd';
      setValue(input, many); setValue(page.querySelectorAll('textarea')[1], many); await sleep(500);
      const onlyDiff = [...page.querySelectorAll('.checkbox')].find(label => label.textContent.includes('仅看差异'))?.querySelector('input');
      if (onlyDiff && !onlyDiff.checked) onlyDiff.click();
      const expand = [...page.querySelectorAll('button')].find(button => button.textContent.includes('全页展开'));
      expand.click(); input.blur(); await key('f', ['control']); await key('a', ['control']); await edit('needleEnd');
      check('diff全文查找能定位未渲染及折叠的远端行', bar.querySelector('.text-find__count').textContent === '1 / 2'
        && [...page.querySelectorAll('.diff-row__text')].some(node => node.textContent === 'needleEnd' && node.getClientRects().length));
      await key('Escape');
      [...page.querySelectorAll('button')].find(button => button.textContent.includes('退出展开')).click();
    } else {
      await key('Escape'); page.querySelector('[aria-label="展开输出"]').click();
      await key('f', ['control']); await key('a', ['control']); await edit('alpha');
      check(`${id} 展开输出仍能查找高亮`, !bar.hidden && bar.getBoundingClientRect().height > 20 && CSS.highlights.size > 0 && input.getClientRects().length === 0);
      await key('Escape'); page.querySelector('[aria-label="返回并排视图"]').click();
    }
    const confirmation = confirmDialog({ title: '查找隔离测试', description: '测试模态框焦点保护。' });
    await sleep(100);
    const focused = document.activeElement; await key('f', ['control']);
    check(`${id} 模态框打开时CtrlF不抢焦点`, bar.hidden && document.activeElement === focused);
    document.querySelector('.modal-card__actions .btn--ghost').click(); await confirmation;
    // A report/session switch must search its own data without overwriting either draft.
    await key('f', ['control']); await key('a', ['control']); await edit('alpha');
    const savedDraft = input.value;
    if (id === 'diff-tool') {
      document.querySelector('[aria-label="新增对比"]').click(); await sleep(100);
      const newPage = document.querySelector('.diff-session');
      const newInput = newPage.querySelector('textarea'); setValue(newInput,'other tab');
      newInput.focus(); await key('f', ['control']); await edit('alpha');
      check(`${id} 新页签查找隔离`, newPage !== page && newPage.querySelector('.text-find__count').textContent === '0 / 0' && input.value === savedDraft);
      document.querySelector('[role="tab"][aria-controls="diff-panel-1"]').click(); await sleep(100);
    } else {
      page.querySelector('[aria-label="新增报文"]').click(); await sleep(80);
      check(`${id} 切到空报文查找计数清空`, input.value === '' && bar.querySelector('.text-find__count').textContent === '0 / 0');
      page.querySelectorAll('.json-report-tab')[0].click(); await sleep(100);
    }
    check(`${id} 切回页签报文不变且查找更新`, input.value === savedDraft && page.isConnected);
    query.focus(); await key('Escape');
  }

  await go('diff-tool');
  const largePage = document.querySelector('.diff-session');
  const largeText = Array(40).fill('x'.repeat(2000)).join('\n');
  for (const source of largePage.querySelectorAll('.diff-source__input')) setValue(source, largeText);
  const onlyDiff = [...largePage.querySelectorAll('.checkbox')].find(label => label.textContent.includes('仅看差异'))?.querySelector('input');
  if (onlyDiff?.checked) onlyDiff.click();
  await sleep(450); await key('f', ['control']); await key('a', ['control']); await edit('x');
  check('大报文匹配和可视高亮均限制为一万项且不干扰查找输入', largePage.querySelector('.text-find__count').textContent === '1 / 10000+'
    && [...CSS.highlights.values()].every(highlight => highlight.size <= 10000)
    && document.activeElement === largePage.querySelector('.text-find__input')
    && largePage.querySelector('.diff-source__input').value === largeText);
  await key('Escape');

  const body = { data: [{ label: '中文 alpha', zero: 0, flag: false, empty: '', nothing: null, 'a/b~': ['one', 7] }] };
  async function copyAt(page, path, operation) {
    const node = [...page.querySelectorAll('.json-tree__line[data-json-path]')].find(node => node.jsonPath === path);
    node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: innerWidth-2, clientY: innerHeight-2 }));
    const menu = page.querySelector('.json-key-menu');
    const rect = menu.getBoundingClientRect();
    check(`${page.dataset.platformId || 'json'} 菜单${operation} ${path}位于窗口内`, !menu.hidden && rect.right <= innerWidth && rect.bottom <= innerHeight,
      JSON.stringify({ hidden: menu.hidden, rect: { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom }, width: innerWidth, height: innerHeight }));
    [...menu.querySelectorAll('button')].find(button => button.textContent === operation).click(); await sleep(30);
    return window.toolbox.clipboard.read();
  }
  const cases = [
    ['./data[0]/label', '中文 alpha'], ['./data[0]/zero', '0'], ['./data[0]/flag', 'false'],
    ['./data[0]/empty', ''], ['./data[0]/nothing', 'null'], ['./data[0]/a~1b~0[1]', '7'],
    ['./data[0]', JSON.stringify(body.data[0])], ['./', JSON.stringify(body)]
  ];
  for (const tool of getVisibleTools().filter(tool => tool.group === '接口测试工具')) {
    await go(tool.id);
    const page = document.querySelector('.jos-page');
    page.__renderDemoResponse({ status: 200, body }); await sleep(100);
    for (const [path, value] of cases) {
      check(`${tool.id} 复制值 ${path}`, await copyAt(page,path,'复制值') === value);
      check(`${tool.id} 复制路径 ${path}`, await copyAt(page,path,'复制路径') === path);
    }
    page.querySelector('[aria-label="展开响应报文"]').click();
    check(`${tool.id} 展开响应仍能复制字段`, await copyAt(page,'./data[0]/label','复制值') === '中文 alpha');
    const field = [...page.querySelectorAll('.json-tree__key')].find(node => node.jsonPath === './data[0]/label');
    field.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
    await key('Escape');
    check(`${tool.id} Esc关闭右键菜单不退出展开`, page.querySelector('.json-key-menu').hidden && page.classList.contains('is-payload-expanded'));
    field.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
    page.__renderDemoResponse({ status: 200, body: { changed: true } }); await sleep(40);
    check(`${tool.id} 响应更新关闭旧菜单防止复制旧值`, page.querySelector('.json-key-menu').hidden);
    page.querySelector('[aria-label="还原响应报文"]').click();
    page.__renderDemoResponse({ status: 200, body: 'not JSON <response>' }); await sleep(50);
    check(`${tool.id} 非JSON保留原文且无字段菜单`, page.querySelector('.jos-response').textContent.includes('not JSON <response>') && page.querySelector('.json-key-menu').hidden);
    page.__renderDemoResponse({ status: 200, body }); await sleep(50);
    if (tool.id === 'jos-tester') await window.toolbox.smoke.capture('response-field-menu-sp');
  }
  await go('json-tool');
  const jsonPage = document.querySelector('.json-page'); setValue(jsonPage.querySelector('textarea'), JSON.stringify(body)); await sleep(80);
  check('JSON格式化原有右键复制保持一致', await copyAt(jsonPage,'./data[0]/a~1b~0[1]','复制路径') === './data[0]/a~1b~0[1]');
  setTheme('dark'); await sleep(80); await window.toolbox.smoke.capture('text-interactions-dark'); setTheme('light');
}
