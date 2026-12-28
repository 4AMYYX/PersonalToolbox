import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { literalMatches } from '../../core/text-search.js';

export function createCodeSearch(page,host,editor) {
 let matches=[],index=-1,marks=[],composing=false;
 const input=h('input',{class:'input',type:'search','aria-label':'搜索反编译代码',placeholder:'搜索代码…'});
 const count=h('span',{'aria-live':'polite',class:'text-find__count'});
 const bar=h('div',{class:'decompile__find',role:'search',hidden:true},input,count,
  h('button',{class:'icon-btn',title:'上一个（↑）',onclick:()=>navigate(-1)},icon('arrow-up',15)),
  h('button',{class:'icon-btn',title:'下一个（↓）',onclick:()=>navigate(1)},icon('arrow-down',15)),
  h('button',{class:'icon-btn','aria-label':'关闭代码搜索',onclick:close},icon('close',15)));
 host.before(bar);
 function paint(){marks.forEach(m=>m.clear());marks=[];matches.forEach((m,i)=>marks.push(editor.markText(editor.posFromIndex(m.start),editor.posFromIndex(m.end),{className:i===index?'decompile-search-current':'decompile-search-match'})));count.textContent=matches.length?`${index+1} / ${matches.length}`:input.value?'0 / 0':'输入搜索内容';}
 function reveal(){if(index>=0)editor.scrollIntoView({from:editor.posFromIndex(matches[index].start),to:editor.posFromIndex(matches[index].end)},80);}
 function refresh(){if(bar.hidden)return;matches=literalMatches(editor.getValue(),input.value);index=matches.length?0:-1;paint();}
 function navigate(delta){if(!matches.length)return;index=(index+delta+matches.length)%matches.length;paint();reveal();}
 function close(){bar.hidden=true;marks.forEach(m=>m.clear());marks=[];editor.refresh();editor.focus();}
 function key(event){if(!page.isConnected||!page.getClientRects().length||event.defaultPrevented||event.isComposing||composing||event.keyCode===229||document.querySelector('dialog[open]'))return;
  if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='f'){event.preventDefault();event.stopPropagation();bar.hidden=false;editor.refresh();refresh();input.focus();input.select();}
  else if(!bar.hidden&&bar.contains(event.target)&&['ArrowUp','ArrowDown','Enter','Escape'].includes(event.key)){event.preventDefault();event.stopPropagation();if(event.key==='Escape')close();else navigate(event.key==='ArrowUp'||event.shiftKey?-1:1);}
 }
 input.addEventListener('input',()=>{if(!composing){refresh();reveal();}});input.addEventListener('compositionstart',()=>{composing=true;});input.addEventListener('compositionend',()=>{composing=false;refresh();reveal();});
 document.addEventListener('keydown',key,true);editor.on('change',refresh);
 return {destroy(){document.removeEventListener('keydown',key,true);editor.off('change',refresh);marks.forEach(m=>m.clear());bar.remove();}};
}
