import { h } from '../../core/dom.js';

export function createDecompileTreeMenu({host,tree,onSelect,onCopy}) {
  let target = null;
  const anchors=new Map();
  function close() {if(menu.matches(':popover-open'))menu.hidePopover();menu.hidden=true;target=null;}
  const menu=h('div',{class:'input-context-menu json-key-menu',popover:'manual',role:'menu','aria-label':'文件目录操作',hidden:true},
    h('button',{class:'input-context-menu__item',type:'button',role:'menuitem',onclick:()=>{const id=target;close();if(id)void onCopy(id);}},'复制路径'));
  host.append(menu);
  function open(event) {
    const row=event.target.closest?.('.decompile__node');
    if(!row||!tree.contains(row)||!row.getClientRects().length||row.disabled)return;
    event.preventDefault();target=row.dataset.nodeId;onSelect(target);menu.hidden=false;if(!menu.matches(':popover-open'))menu.showPopover();
    anchors.clear();for(let element=tree;element;element=element.parentElement)anchors.set(element,{top:element.scrollTop,left:element.scrollLeft});
    const rect=menu.getBoundingClientRect();menu.style.left=`${Math.max(8,Math.min(event.clientX,innerWidth-rect.width-8))}px`;menu.style.top=`${Math.max(8,Math.min(event.clientY,innerHeight-rect.height-8))}px`;
    menu.querySelector('button').focus({preventScroll:true});
  }
  function pointer(event){if(!menu.contains(event.target))close();}
  function key(event){if(!menu.hidden&&event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}}
  function scroll(event){const element=event.target===document?document.scrollingElement:event.target;const before=anchors.get(element);if(before&&(before.top!==element.scrollTop||before.left!==element.scrollLeft))close();}
  const observer=new MutationObserver(close);observer.observe(tree,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
  tree.addEventListener('contextmenu',open);document.addEventListener('pointerdown',pointer);document.addEventListener('keydown',key,true);document.addEventListener('scroll',scroll,true);window.addEventListener('resize',close);window.addEventListener('blur',close);
  return {close,destroy(){observer.disconnect();close();menu.remove();tree.removeEventListener('contextmenu',open);document.removeEventListener('pointerdown',pointer);document.removeEventListener('keydown',key,true);document.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',close);window.removeEventListener('blur',close);}};
}
