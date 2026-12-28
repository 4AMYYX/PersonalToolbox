import { sleep } from '../core/format.js';

export async function runDecompilePaneSmoke({router,check,node,click,editor,button,idle}) {
 const nav=()=>document.querySelector('.decompile__navigation'),page=()=>document.querySelector('.decompile-page');
 const splitter=button('splitter'),tree=button('tree'),originalWidth=nav().getBoundingClientRect().width;
 await click(node('Sample.class'));const code=editor().getValue();
 function drag(delta) {
  const rect=splitter.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+20;
  splitter.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:37,clientX:x,clientY:y}));
  window.dispatchEvent(new PointerEvent('pointermove',{pointerId:37,clientX:x+delta,clientY:y}));
  window.dispatchEvent(new PointerEvent('pointerup',{pointerId:37,clientX:x+delta,clientY:y}));
 }
 drag(180);await sleep(90);const dragged=nav().getBoundingClientRect().width;
 check('拖动分隔线可向右扩宽目录且不改代码',dragged>originalWidth+150&&editor().getValue()===code);
 splitter.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'ArrowRight'}));await sleep(50);
 check('分隔线支持键盘调整宽度',nav().getBoundingClientRect().width>dragged+20);
 drag(4000);await sleep(70);check('过度拖动保留右侧代码区且不撑宽页面',button('editor').clientWidth>=295&&document.body.scrollWidth<=innerWidth);
 splitter.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));await sleep(70);
 check('双击分隔线还原默认宽度',Math.abs(nav().getBoundingClientRect().width-originalWidth)<3);
 splitter.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Home'}));await sleep(60);
 const label=node('Sample.class').querySelector('span:last-child');tree.scrollLeft=tree.scrollWidth;await sleep(60);
 check('深层目录内横向滚动可读完整文件名',tree.scrollWidth>tree.clientWidth&&tree.scrollLeft>0&&label.clientWidth>=label.scrollWidth-1&&getComputedStyle(label).textOverflow!=='ellipsis',JSON.stringify({width:tree.clientWidth,content:tree.scrollWidth,left:tree.scrollLeft,labelWidth:label.clientWidth,labelContent:label.scrollWidth,overflow:getComputedStyle(label).textOverflow}));
 splitter.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));await sleep(60);
 async function openMenu(row) {
  row.scrollIntoView({block:'nearest',inline:'nearest'});await sleep(60);
  const rect=row.getBoundingClientRect(),viewport=tree.getBoundingClientRect();row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:Math.max(viewport.left+10,Math.min(rect.left+30,viewport.right-30)),clientY:Math.max(viewport.top+10,Math.min(rect.top+10,viewport.bottom-20))}));await sleep(30);
  return document.querySelector('[aria-label="文件目录操作"]');
 }
 for(const [name,expected] of [['deep','example.deep'],['Sample.class','example.deep.Sample'],['image.bin','image.bin']]) {
  const menu=await openMenu(node(name));check(`${name}右键提供复制路径`,Boolean(menu&&!menu.hidden&&menu.matches(':popover-open')));
  menu.querySelector('button').click();await idle();check(`${name}复制点号路径准确`,(await window.toolbox.clipboard.read())===expected);
 }
 await openMenu(node('Sample.class'));document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
 check('Escape关闭右键菜单',document.querySelector('[aria-label="文件目录操作"]').hidden);
 drag(120);await sleep(70);const width=nav().getBoundingClientRect().width;
 tree.scrollLeft=tree.scrollWidth;tree.scrollTop=80;const scrollTree={left:tree.scrollLeft,top:tree.scrollTop};editor().scrollTo(0,700);const top=editor().getScrollInfo().top;
 button('expand').click();await sleep(120);
 check('展开代码覆盖工作区且保留同一编辑器',page().classList.contains('is-code-expanded')&&nav().getBoundingClientRect().width===0&&button('editor').clientWidth>width+300&&editor().getValue()===code&&button('expand').getAttribute('aria-expanded')==='true');
 check('展开保留代码滚动位置',Math.abs(editor().getScrollInfo().top-top)<3);
 document.querySelectorAll('.toast').forEach(n=>n.remove());await window.toolbox.smoke.capture('decompile-code-expanded');
 button('copy').click();await idle();check('展开时仍能复制当前代码',(await window.toolbox.clipboard.read())===code);
 button('expand').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await sleep(100);
 check('Escape还原宽度及目录滚动位置',!page().classList.contains('is-code-expanded')&&Math.abs(nav().getBoundingClientRect().width-width)<3&&tree.scrollLeft===scrollTree.left&&tree.scrollTop===scrollTree.top);
 button('expand').click();await sleep(60);router.go('jar-compare');await sleep(100);router.go('java-decompile');await sleep(120);
 check('切换工具保留展开状态和代码',page().classList.contains('is-code-expanded')&&editor().getValue()===code);
 button('expand').click();await sleep(70);check('还原按钮恢复目录和拖宽结果',nav().getBoundingClientRect().width>0&&Math.abs(nav().getBoundingClientRect().width-width)<3&&button('expand').getAttribute('aria-expanded')==='false');
 const menu=await openMenu(node('Sample.class'));router.go('jar-compare');await sleep(90);check('离开工具关闭右键菜单',menu.hidden);router.go('java-decompile');await sleep(90);
}
