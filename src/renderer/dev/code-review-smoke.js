import { sleep } from '../core/format.js';
import { showArchiveDiff } from '../tools/archive-update/diff-view.js';
export async function runCodeReviewSmoke(editor,check){
 const original=editor.getValue();editor.focus();editor.getInputField().dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true,bubbles:true,cancelable:true}));
 const input=document.querySelector('[aria-label="搜索反编译代码"]');input.value='return';input.dispatchEvent(new Event('input'));await sleep(50);
 check('CtrlF搜索条位于代码面板内',!input.closest('[hidden]')&&Boolean(input.closest('.decompile__code'))&&document.activeElement===input);
 const counter=input.nextElementSibling.textContent;input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));check('搜索向下切换匹配',input.nextElementSibling.textContent!==counter);input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true,cancelable:true}));check('搜索向上切回且不改代码',input.nextElementSibling.textContent===counter&&editor.getValue()===original);
 input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));check('Escape关闭搜索',input.closest('[hidden]')!==null);
 const long='x'.repeat(400),left=['head',long,'sameA','sameB',...Array.from({length:80},(_,i)=>'line'+i)].join('\n'),right=['insert1','insert2','head',long,'sameA','extra','sameB',...Array.from({length:80},(_,i)=>'line'+i)].join('\n');
 const dialog=showArchiveDiff({oldText:left,newText:right,title:'alignment fixture',engine:'文本',comparison:true});await sleep(100);
 const editors=[...document.querySelectorAll('.archive-diff .CodeMirror')].map(n=>n.CodeMirror);
 const a=editors[0].charCoords({line:3,ch:0},'local').top,b=editors[1].charCoords({line:6,ch:0},'local').top;check('插入行后相同代码左右对齐',Math.abs(a-b)<2,JSON.stringify({a,b}));
 editors[0].scrollTo(160,100);editors[0].getScrollerElement().dispatchEvent(new Event('scroll'));await sleep(80);check('对比横向与纵向滚动同步',Math.abs(editors[0].getScrollInfo().left-editors[1].getScrollInfo().left)<2&&Math.abs(editors[0].getScrollInfo().top-editors[1].getScrollInfo().top)<2);
 check('对齐空白不改变原始代码',editors[0].getValue()===left&&editors[1].getValue()===right);dialog.close();
}
