import { icon } from '../../core/icons.js';

/** Resize the local split pane; full-page mode reuses the same editor and tree. */
export function createDecompileLayout({page,workspace,navigation,splitter,tree,editor,expandButton}) {
  let width = null, drag = null, expanded = false, disposed = false, treeScroll = null, frame = 0;
  function bounds() {
    const available=workspace.getBoundingClientRect().width;
    const min=Math.min(220,Math.max(140,available*.35));
    return {min,max:Math.max(min,available-308)};
  }
  function setWidth(value) {
    const {min,max}=bounds();width=Math.round(Math.max(min,Math.min(value,max)));
    workspace.style.setProperty('--decompile-tree-width',`${width}px`);updateAria();
  }
  function updateAria() {
    const {min,max}=bounds();splitter.setAttribute('aria-valuemin',String(Math.round(min)));splitter.setAttribute('aria-valuemax',String(Math.round(max)));
    splitter.setAttribute('aria-valuenow',String(Math.round(navigation.getBoundingClientRect().width)));
  }
  function endDrag() {
    if(drag&&splitter.hasPointerCapture(drag.id))splitter.releasePointerCapture(drag.id);
    drag=null;page.classList.remove('is-resizing');
  }
  function down(event) {
    if(event.button!==0||expanded)return;
    event.preventDefault();drag={id:event.pointerId,start:event.clientX,width:navigation.getBoundingClientRect().width};page.classList.add('is-resizing');
    try{splitter.setPointerCapture(event.pointerId);}catch{/* Synthetic smoke input has no native pointer capture. */}
  }
  function move(event) {if(drag&&event.pointerId===drag.id)setWidth(drag.width+event.clientX-drag.start);}
  function up(event) {if(drag&&event.pointerId===drag.id)endDrag();}
  function reset() {endDrag();width=null;workspace.style.removeProperty('--decompile-tree-width');updateAria();}
  function key(event) {
    const {min,max}=bounds(),step=event.shiftKey?64:24,current=navigation.getBoundingClientRect().width;
    const value=event.key==='ArrowRight'?current+step:event.key==='ArrowLeft'?current-step:event.key==='Home'?min:event.key==='End'?max:null;
    if(value===null)return;event.preventDefault();setWidth(value);
  }
  function setExpanded(value) {
    endDrag();const scroll=editor.getScrollInfo();
    if(value)treeScroll={left:tree.scrollLeft,top:tree.scrollTop};
    expanded=value;page.classList.toggle('is-code-expanded',value);
    const label=value?'还原代码显示':'展开代码显示';expandButton.title=label;expandButton.setAttribute('aria-label',label);expandButton.setAttribute('aria-expanded',String(value));expandButton.replaceChildren(icon(value?'collapse':'expand',18));
    cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(disposed)return;editor.refresh();editor.scrollTo(scroll.left,scroll.top);if(!value&&treeScroll){tree.scrollLeft=treeScroll.left;tree.scrollTop=treeScroll.top;}updateAria();});
    expandButton.focus({preventScroll:true});
  }
  const toggle=()=>setExpanded(!expanded);
  function escape(event) {if(event.key==='Escape'&&!event.defaultPrevented&&expanded){event.preventDefault();setExpanded(false);}}
  splitter.addEventListener('pointerdown',down);splitter.addEventListener('keydown',key);splitter.addEventListener('dblclick',reset);
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);window.addEventListener('blur',endDrag);
  expandButton.addEventListener('click',toggle);page.addEventListener('keydown',escape);
  const observer=new ResizeObserver(()=>{if(!page.isConnected||workspace.clientWidth<=0)return;if(!expanded){if(width!==null)setWidth(width);else updateAria();}});observer.observe(workspace);
  return {deactivate:endDrag,destroy(){disposed=true;endDrag();cancelAnimationFrame(frame);observer.disconnect();splitter.removeEventListener('pointerdown',down);splitter.removeEventListener('keydown',key);splitter.removeEventListener('dblclick',reset);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);window.removeEventListener('blur',endDrag);expandButton.removeEventListener('click',toggle);page.removeEventListener('keydown',escape);}};
}
