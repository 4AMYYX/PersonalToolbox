import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';
import { runJarCompareSmoke } from './jar-compare-smoke.js';
import { runJavaDecompileSmoke } from './java-decompile-smoke.js';

export async function runArchiveUpdateSmoke({ router,record }) {
  const check = (name,ok,detail='') => record(`更新工具 · ${name}`,ok,detail);
  const files = await window.toolbox.smoke.updateFixtures();
  const wait = async (predicate,label) => { for(let i=0;i<400;i++){ if(predicate())return; await sleep(30); } throw new Error(`等待超时：${label}；${document.querySelector('.archive-update__error')?.textContent || ''}`); };
  const go = async kind => { router.go(`update-${kind}`);await wait(()=>router.currentId()===`update-${kind}`&&Boolean(document.querySelector(`[data-update-kind="${kind}"]`)),kind); };
  const button = id => document.querySelector(`[data-testid="${id}"]`);
  const idle = () => wait(()=>!button('update-pick-sources').disabled,'操作结束');
  const pick = async (side,key) => { await window.toolbox.smoke.updateFixtures({pick:[key]});button(`update-pick-${side}`).click();await idle(); };
  const click = async id => { button(id).click();await idle(); };
  const plan = async () => { button('update-plan').click();await idle(); };
  const diffButton = () => document.querySelector('[data-diff-item]');
  const verify = async input => window.toolbox.smoke.updateVerify(input);

  check('更新工具一级目录已注册且四个实现不折叠', Boolean(document.querySelector('[data-directory-id="group-update-tools"]'))
    && ['java-decompile','jar-compare','update-jar','update-war'].every(id=>Boolean(document.querySelector(`.nav-item[data-tool="${id}"]`))));
  await go('jar');
  check('JAR默认空状态禁止执行且支持两侧撤销按钮', button('update-plan').disabled && button('update-execute').disabled
    && button('update-undo-sources').disabled && button('update-undo-target').disabled);
  await pick('sources','newClass');
  check('导入class显示完整路径与类名并自动收集内部类',button('update-sources').textContent.includes(files.source)
    && button('update-sources').textContent.includes('example.deep.Sample') && button('update-sources').textContent.includes('自动收集'));
  await pick('target','longJar');
  check('目标JAR显示完整更新前路径和位置按钮',button('update-target').textContent.includes(files.jar)&&Boolean(button('update-target').querySelector('button')));
  await plan();
  check('按完整类名生成覆盖计划并允许执行',document.querySelector('tbody').textContent.includes('example/deep/Sample.class')&&!button('update-execute').disabled);
  const draftPage=document.querySelector('.archive-update-page');
  await go('war');await go('jar');
  check('跨工具切换保留导入和计划缓存',document.querySelector('.archive-update-page')===draftPage&&!button('update-execute').disabled);
  diffButton().click();await wait(()=>Boolean(document.querySelector('.archive-diff[open]')),'class对比');await idle();
  let dialog=document.querySelector('.archive-diff');let editors=[...dialog.querySelectorAll('.CodeMirror')].map(node=>node.CodeMirror);
  await sleep(200);editors.forEach(editor=>editor.refresh());await sleep(80);
  check('双栏对比包含旧新反编译代码并只读',editors.length===2&&editors[0].getValue().includes('old-')&&editors[1].getValue().includes('new-')&&editors.every(editor=>editor.getOption('readOnly')));
  editors[0].scrollTo(null,700);
  // Hidden test windows do not always dispatch a native scroller event after scrollTo.
  editors[0].getScrollerElement().dispatchEvent(new Event('scroll'));
  await sleep(100);
  check('对比支持同步滚动且可以查看长代码',editors[0].getScrollInfo().top>100&&Math.abs(editors[0].getScrollInfo().top-editors[1].getScrollInfo().top)<3,
    JSON.stringify(editors.map(editor=>editor.getScrollInfo().top)));
  dialog.querySelector('.checkbox input').click();editors[1].scrollTo(null,0);await sleep(60);
  check('关闭同步后左右可独立滚动',editors[0].getScrollInfo().top>100&&editors[1].getScrollInfo().top===0);
  await window.toolbox.smoke.capture('update-class-diff-light');
  dialog.querySelector('[aria-label="关闭对比"]').click();
  await click('update-execute');
  let inspected=await verify();
  check('默认生成新包且原包未改动',inspected.jarClassUpdated&&inspected.originalPreserved);
  check('更新结果显示前后路径且不能重复执行计划',button('update-result').textContent.includes(files.jar)&&button('update-result').textContent.includes('.patched.jar')&&button('update-execute').disabled);
  for(const pathButton of document.querySelectorAll('.archive-update__path button')) { pathButton.click();await idle(); }
  inspected=await verify();
  check('源文件、原包、输出包都能一键打开所在目录',inspected.revealed.includes(files.source)&&inspected.revealed.includes(files.jar)&&inspected.revealed.some(file=>file.endsWith('.patched.jar')));
  diffButton().click();await wait(()=>Boolean(document.querySelector('.archive-diff[open]')),'更新后的快照');await idle();
  editors=[...document.querySelectorAll('.archive-diff .CodeMirror')].map(node=>node.CodeMirror);
  check('更新后仍能回看旧新class内容',editors[0].getValue().includes('old-')&&editors[1].getValue().includes('new-'));
  document.querySelector('.archive-diff [aria-label="关闭对比"]').click();
  await pick('sources','otherClass');check('二次导入使原计划失效',button('update-execute').disabled&&!document.querySelector('tbody [data-item-id]'));
  await click('update-undo-sources');check('撤销二次导入恢复原class',button('update-sources').textContent.includes(files.source)&&!button('update-sources').textContent.includes('Other.class'));
  await click('update-clear-sources');check('清空左侧可重新导入',button('update-plan').disabled);
  await click('update-undo-sources');check('清空后可撤销并恢复文件',button('update-sources').textContent.includes(files.source));
  await click('update-clear-target');check('右侧清空使计划失效',button('update-plan').disabled);
  await click('update-undo-target');check('右侧撤销恢复原目标',button('update-target').textContent.includes(files.jar));
  await plan();await pick('sources','newClass');
  check('重新选择相同文件也使旧计划失效',button('update-execute').disabled&&!document.querySelector('tbody [data-item-id]'));
  await plan();
  document.querySelector('[aria-label="输出模式"]').value='overwrite';
  await click('update-execute'); inspected=await verify({overwrite:true});
  check('覆盖模式生成备份并实际替换class',inspected.backupExists&&inspected.jarClassUpdated&&button('update-result').textContent.includes('.jar.bak'));
  diffButton().click();await wait(()=>Boolean(document.querySelector('.archive-diff[open]')),'覆盖后对比');await idle();
  editors=[...document.querySelectorAll('.archive-diff .CodeMirror')].map(node=>node.CodeMirror);
  check('原包覆盖后仍读取更新前快照',editors[0].getValue().includes('old-')&&editors[1].getValue().includes('new-'));
  document.querySelector('.archive-diff [aria-label="关闭对比"]').click();
  const updatePage=document.querySelector('.archive-update-page');
  for(const theme of ['light','dark']) {
    setTheme(theme);await sleep(230);
    await window.toolbox.smoke.viewport({width:1120,height:700});await sleep(100);
    check(`${theme}长路径及窄窗口不撑宽页面`,document.body.scrollWidth<=innerWidth&&updatePage.scrollWidth<=updatePage.clientWidth+2);
    await window.toolbox.smoke.capture(`update-jar-${theme}-narrow`);
  }
  await window.toolbox.smoke.viewport({width:1440,height:900});setTheme('light');
  await go('war');
  check('WAR界面独立缓存且默认class模式',document.querySelector('[aria-label="WAR 更新方式"]').value==='class'&&button('update-plan').disabled);
  await pick('sources','newClass');await pick('target','war');await plan();
  check('WAR的class多位置冲突禁止执行',button('update-execute').disabled&&document.querySelector('tbody').textContent.includes('待确认'));
  while([...document.querySelectorAll('[data-item-id]')].some(row=>row.children[1].textContent==='待确认')) {
    const choose=[...document.querySelectorAll('[data-item-id]')].find(row=>row.children[1].textContent==='待确认').querySelector('[data-destination]');
    choose.click();await wait(()=>Boolean(document.querySelector('.archive-choice[open]')),'冲突位置');
    const select=document.querySelector('.archive-choice select');select.value=[...select.options].find(option=>option.textContent.includes('WEB-INF/classes/')).value;select.dispatchEvent(new Event('change'));
    document.querySelector('.archive-choice .btn--primary').click();await idle();
  }
  await click('update-execute');inspected=await verify({kind:'war'});check('WAR class模式可更新WEB-INF/classes',inspected.warClassUpdated);
  const warMode=document.querySelector('[aria-label="WAR 更新方式"]');warMode.value='jar';warMode.dispatchEvent(new Event('change'));await idle();
  check('切换整JAR模式清空不兼容源文件及旧计划',button('update-plan').disabled&&button('update-sources').textContent.includes('JAR'));
  await pick('sources','newJar');await plan();check('整JAR按去版本名称匹配目标落点',!button('update-execute').disabled&&document.querySelector('tbody').textContent.includes('WEB-INF/lib/target-1.0.jar'));
  await click('update-execute');inspected=await verify({kind:'war'});check('WAR整JAR替换内容正确',inspected.nestedJarUpdated);
  await pick('sources','unmatched');
  button('update-plan').click();await wait(()=>Boolean(document.querySelector('.archive-choice[open]')),'未匹配JAR弹框');
  check('WAR未匹配JAR主动弹出覆盖或增加选项',document.querySelector('.archive-choice').textContent.includes('未找到对应 JAR')&&document.querySelector('.archive-choice select').options.length>=3);
  let select=document.querySelector('.archive-choice select');select.value=[...select.options].find(option=>option.textContent.includes('增加新 JAR')).value;select.dispatchEvent(new Event('change'));
  document.querySelector('.archive-choice .btn--primary').click();await idle();await click('update-execute');
  inspected=await verify({kind:'war'});check('未匹配JAR确认增加后写入新条目',inspected.added);
  button('update-plan').click();await wait(()=>Boolean(document.querySelector('.archive-choice[open]')),'再次选择');
  select=document.querySelector('.archive-choice select');select.value=[...select.options].find(option=>option.textContent.includes('覆盖已有 JAR')).value;select.dispatchEvent(new Event('change'));
  document.querySelector('.archive-choice .btn--primary').click();await idle();await click('update-execute');
  inspected=await verify({kind:'war'});check('未匹配JAR可明确覆盖用户选择的已有JAR',inspected.manualReplacement&&!inspected.added);
  document.querySelectorAll('.toast').forEach(node=>node.remove());
  await window.toolbox.smoke.capture('update-war-result');
  await pick('sources','malformed');
  check('无效class/JAR导入报错且保留原选择',!document.querySelector('.archive-update__error').hidden&&button('update-sources').textContent.includes('completely-other.jar'));
  await go('jar');
  check('JAR与WAR源目标互不串用',button('update-target').textContent.includes(files.jar)&&button('update-sources').textContent.includes(files.source));
  const sessionId = 'not-an-approved-session';
  let rejected = false;
  try { await window.toolbox.archiveUpdate.action('reveal',{sessionId,path:files.source}); } catch { rejected=true; }
  check('失效会话不能打开任意文件路径',rejected);
  check('专项没有残留对话框',!document.querySelector('.archive-choice[open], .archive-diff[open]'));
  await runJarCompareSmoke({router,record});
  await runJavaDecompileSmoke({router,record});
}
