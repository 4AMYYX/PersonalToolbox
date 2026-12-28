import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';

export async function runJarCompareSmoke({router,record}) {
  const check = (name,ok,detail='') => record(`JAR包对比 · ${name}`,ok,detail);
  const button = id => document.querySelector(`[data-testid="compare-${id}"]`);
  const wait = async (predicate,label) => { for(let i=0;i<500;i++){if(predicate())return;await sleep(30);}throw Error(`等待超时：${label}`); };
  router.go('jar-compare');await wait(()=>Boolean(button('run')),'进入JAR对比');
  const idle = () => wait(()=>!button('pick-sources').disabled,'对比操作结束');
  const pick = async (side,key) => { await window.toolbox.smoke.updateFixtures({pick:[key]});button(`pick-${side}`).click();await idle(); };
  const run = async () => { button('run').click();await idle(); };
  const select = name => { button('files').value=name;button('files').dispatchEvent(new Event('change')); };
  const filter = value => { const input=document.querySelector('[aria-label="按文件名筛选"]');input.value=value;input.dispatchEvent(new Event('input')); };
  const show = async () => { button('show').click();await idle();await wait(()=>Boolean(document.querySelector('.archive-diff[open]')),'文件差异窗口'); };
  const close = () => document.querySelector('[aria-label="关闭对比"]').click();
  const entries = [...document.querySelectorAll('.nav-item')].map(node=>node.dataset.tool);
  check('菜单位于更新JAR之前且没有新增目录快捷键',entries.indexOf('jar-compare')<entries.indexOf('update-jar'));
  check('空界面禁止对比且不打开差异窗口',button('run').disabled&&!document.querySelector('.archive-diff[open]'));
  await pick('sources','compareLeft');await pick('target','compareRight');await run();
  check('对比完成先显示汇总和筛选控件',document.querySelector('.archive-compare__results').textContent.includes('新增 1')&&button('files').options.length===6&&document.querySelector('.archive-compare__start').textContent.includes('对比完成'));
  check('不自动选文件或展开全部差异',!button('files').value&&button('show').disabled&&!document.querySelector('.archive-diff[open]'));
  filter('sample.class');check('文件名不区分大小写筛选',button('files').options.length===1&&button('files').options[0].value==='example/deep/Sample.class');
  select('example/deep/Sample.class');await show();
  const panes=[...document.querySelectorAll('.archive-diff .CodeMirror')].map(node=>node.CodeMirror);
  check('只显示选中文件的Java8反编译差异',panes[0].getValue().includes('old-0')&&panes[1].getValue().includes('new-0')&&panes.every(cm=>cm.getOption('readOnly')));
  check('左右标题明确为两个JAR',document.querySelector('.archive-diff__panes').textContent.includes('左侧 JAR')&&document.querySelector('.archive-diff__panes').textContent.includes('右侧 JAR'));
  await window.toolbox.smoke.capture('jar-compare-class-diff');close();
  filter('changed.txt');select('changed.txt');await show();
  check('选择文本文件显示该文件文本差异',document.querySelectorAll('.archive-diff .CodeMirror')[0].CodeMirror.getValue()==='old config'&&document.querySelectorAll('.archive-diff .CodeMirror')[1].CodeMirror.getValue()==='new config');close();
  filter('image.bin');select('image.bin');await show();
  check('二进制文件显示哈希而非乱码',document.querySelectorAll('.archive-diff .CodeMirror')[0].CodeMirror.getValue().includes('SHA-256'));close();
  filter('not-exists');check('无匹配结果时提示并禁止查看',button('files').options.length===0&&button('show').disabled&&document.querySelector('.archive-compare__selection').textContent.includes('没有文件'));
  filter('');const status=document.querySelector('[aria-label="差异类型"]');status.value='added';status.dispatchEvent(new Event('change'));
  check('按新增类型筛选后仍需用户选择文件',button('files').options.length===1&&button('files').options[0].value==='added.txt'&&button('show').disabled);
  select('added.txt');await show();check('新增文件左侧空白且右侧显示内容',document.querySelectorAll('.archive-diff .CodeMirror')[0].CodeMirror.getValue()===''&&document.querySelectorAll('.archive-diff .CodeMirror')[1].CodeMirror.getValue()==='added');close();
  status.value='all';status.dispatchEvent(new Event('change'));check('可查看相同文件',button('files').options.length===7);
  filter('Sample');router.go('update-war');await sleep(80);router.go('jar-compare');await wait(()=>Boolean(button('run')),'返回对比');
  check('跨工具切换缓存左右文件及筛选结果',button('sources').textContent.includes('compare-left.jar')&&document.querySelector('[aria-label="按文件名筛选"]').value==='Sample');
  for(const [side,key] of [['sources','newClass'],['target','war'],['sources','invalidJar'],['target','invalidJar']]){
    await pick(side,key);const popup=document.querySelector('[role="alertdialog"][open]');
    check(`${side}/${key}弹框且保留原选择`,Boolean(popup)&&button('sources').textContent.includes('compare-left.jar')&&button('target').textContent.includes('compare-right.jar')&&!document.querySelector('.archive-compare__results').hidden);
    popup?.querySelector('button').click();
  }
  button('clear-target').click();await idle();check('清空右侧使对比结果失效',button('run').disabled&&document.querySelector('.archive-compare__results').hidden);
  button('undo-target').click();await idle();check('撤销恢复右侧JAR但需重新对比',!button('run').disabled&&document.querySelector('.archive-compare__results').hidden);
  await run();await pick('sources','compareLeft');check('重新导入同一文件也清除旧结果',document.querySelector('.archive-compare__results').hidden);
  await pick('target','compareLeft');await run();check('相同包对比没有差异且不误报',button('files').options.length===0&&document.querySelector('.archive-update__summary').textContent.includes('修改 0'));
  await pick('target','compareRight');await run();
  for(const theme of ['light','dark']){
    setTheme(theme);await window.toolbox.smoke.viewport({width:1120,height:700});await sleep(80);
    check(`${theme}窄窗口内容不撑宽页面`,document.documentElement.scrollWidth<=window.innerWidth+1);
    await window.toolbox.smoke.capture(`jar-compare-${theme}`);
  }
  setTheme('light');await window.toolbox.smoke.viewport({width:1440,height:900});
  check('对比没有遗留弹框',!document.querySelector('.archive-diff[open], [role="alertdialog"][open]'));
}
