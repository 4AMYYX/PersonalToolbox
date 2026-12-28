import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { createDecompileLayout } from './pane-layout.js';
import { createDecompileTreeMenu } from './tree-menu.js';
import { createCodeSearch } from './code-search.js';

const button = (text,glyph,onclick,props={}) => h('button',{class:'btn btn--sm',type:'button',onclick,...props},icon(glyph,15),text);

export default {
  id:'java-decompile',title:'反编译工具',group:'更新工具',order:1,icon:'code',keepAlive:true,fixedViewport:true,
  description:'逐级浏览 class、JAR 与 WAR，选择文件查看反编译代码',keywords:['java','class','jar','war','反编译','JD'],
  async mount(container) {
    const api = window.toolbox.archiveUpdate;
    let state = await api.action('open',{kind:'decompile'}), busy = false, disposed = false, selectedId = '', errorDialog = null;
    const records = new Map(), codeCache = new Map();
    const action = (name,input={}) => api.action(name,{sessionId:state.sessionId,...input});
    const treeContent=h('div',{class:'decompile__tree-content'});
    const tree = h('div',{class:'decompile__tree',role:'tree','aria-label':'包内目录','data-testid':'decompile-tree'},treeContent);
    const editorHost = h('div',{class:'decompile__editor','data-testid':'decompile-editor'});
    const editor = window.CodeMirror(editorHost,{value:'导入 class、JAR 或 WAR，然后在左侧选择 class 查看反编译代码。',readOnly:true,lineNumbers:true,lineWrapping:false,viewportMargin:10,screenReaderLabel:'反编译代码（只读）'});
    const title = h('code',{text:'尚未选择文件',class:'decompile__title'});
    const engine = h('span',{class:'archive-update__summary',text:'只读查看'});
    const source = h('code',{class:'decompile__source',text:'尚未导入文件'});
    const status = h('span',{class:'archive-update__progress','aria-live':'polite',text:'就绪'});
    const pick = button('导入文件','folder',() => void change('pick'),{class:'btn btn--primary','data-testid':'decompile-pick'});
    const undo = button('撤销导入','undo',() => void change('undo'),{'data-testid':'decompile-undo'});
    const clear = button('清空','trash',() => void change('clear'),{'data-testid':'decompile-clear'});
    const reveal = button('打开所在目录','external',() => void operate(() => action('reveal',{path:state.sources[0]})),{'data-testid':'decompile-reveal'});
    const copy = button('复制代码','copy',() => void operate(async () => { await window.toolbox.clipboard.write(editor.getValue());toast('已复制代码',{tone:'success'}); }),{'data-testid':'decompile-copy'});
    const collapse = button('收起目录','folder',() => { for(const record of records.values()) if(record.node.expandable) setExpanded(record,false); },{'data-testid':'decompile-collapse'});
    const expandCode=h('button',{type:'button',class:'icon-btn',title:'展开代码显示','aria-label':'展开代码显示','aria-expanded':'false','data-testid':'decompile-expand'},icon('expand',18));
    const navigation=h('aside',{class:'decompile__navigation'},h('div',{class:'decompile__panel-head'},h('strong',{text:'文件目录'}),collapse),tree);
    const splitter=h('div',{class:'decompile__splitter',role:'separator',tabindex:0,'aria-orientation':'vertical','aria-label':'调整目录宽度',title:'拖动调整目录宽度，双击恢复默认','data-testid':'decompile-splitter'});
    const workspace=h('section',{class:'card decompile__workspace'},navigation,splitter,
      h('section',{class:'decompile__code'},h('div',{class:'decompile__panel-head'},title,copy,expandCode),editorHost,h('footer',{class:'decompile__status'},engine,status)));
    const page = h('div',{class:'decompile-page'},
      h('header',{class:'page-head'},h('div',{class:'page-head__main'},h('span',{class:'page-head__icon page-head__icon--blue'},icon('code',20)),
        h('div',{},h('h1',{text:'反编译工具'}),h('p',{text:'浏览包内目录，选择 class 查看反编译代码。'})))),
      h('section',{class:'card decompile__toolbar'},pick,undo,clear,source,reveal),workspace);
    container.append(page);
    const search=createCodeSearch(page,editorHost,editor);
    const layout=createDecompileLayout({page,workspace,navigation,splitter,tree,editor,expandButton:expandCode});
    const treeMenu=createDecompileTreeMenu({host:page,tree,onSelect:id=>setActive(records.get(id)),onCopy:nodeId=>operate(async()=>{const path=await action('copy-path',{nodeId});await window.toolbox.clipboard.write(path);toast('路径已复制',{tone:'success'});})});
    const resize = new ResizeObserver(() => editor.refresh()); resize.observe(editorHost);
    const unsubscribe = api.onProgress(message => { if(!disposed && message.sessionId === state.sessionId)status.textContent=message.message; });
    function popup(message) {
      errorDialog?.close();
      const dialog = h('dialog',{class:'archive-choice',role:'alertdialog','aria-label':'反编译错误'},h('h2',{text:'无法打开文件'}),h('p',{text:message}),
        h('div',{class:'archive-choice__actions'},button('确定','check',()=>dialog.close(),{class:'btn btn--primary'})));
      errorDialog=dialog; dialog.addEventListener('close',()=>{dialog.remove();if(errorDialog===dialog)errorDialog=null;},{once:true});
      document.body.append(dialog);dialog.showModal();
    }
    function disabled() {
      for(const node of page.querySelectorAll('button'))node.disabled=busy;
      undo.disabled=busy||!state.canUndoSources;clear.disabled=reveal.disabled=busy||!state.sources.length;copy.disabled=busy||!selectedId;
    }
    async function operate(fn) {
      if(busy||disposed)return;busy=true;disabled();
      try{await fn();}catch(error){status.textContent='操作未完成';if(!disposed)popup(error.message);}
      finally{busy=false;if(!disposed)disabled();}
    }
    async function change(name) {await operate(async()=>{
      const next=await action(name);
      if(next.revision===state.revision)return;
      treeMenu.close();state=next;records.clear();codeCache.clear();selectedId='';treeContent.replaceChildren();tree.scrollLeft=tree.scrollTop=0;
      editor.setValue('在左侧逐级展开目录，并选择一个 class 或资源文件。');title.textContent='尚未选择文件';engine.textContent='只读查看';
      source.textContent=state.sources[0]||'尚未导入文件';source.title=source.textContent;
      if(state.browser){const root=addNode(state.browser.root,treeContent);if(root.node.expandable)await expand(root);else await view(root);}
      else treeContent.append(h('p',{class:'archive-update__empty',text:'导入文件后，这里显示目录树。'}));
      status.textContent='就绪';
    });}
    function setExpanded(record,expanded) {
      record.expanded=expanded;record.children.hidden=!expanded;record.row.setAttribute('aria-expanded',String(expanded));
      record.chevron.style.transform=expanded?'rotate(90deg)':'';
    }
    function setActive(record) {if(!record)return;for(const item of records.values())item.row.setAttribute('aria-selected',String(item===record));}
    function addNode(node,host) {
      const children=h('div',{class:'decompile__children',role:'group',hidden:true});
      const chevron=h('span',{class:'decompile__chevron'},node.expandable?icon('chevron-right',13):null);
      const row=h('button',{type:'button',class:'decompile__node',role:'treeitem','aria-label':node.name,title:node.path,dataset:{nodeId:node.id,nodeKind:node.kind},
        onclick:()=>void operate(()=>node.expandable?expand(record):view(record))},chevron,icon(node.kind==='directory'?'folder':node.kind==='archive'?'archive':node.kind==='class'?'code':'sample',15),h('span',{text:node.name}));
      const record={node,row,children,chevron,loaded:false,expanded:false};
      if(node.expandable)row.setAttribute('aria-expanded','false');else row.setAttribute('aria-selected','false');
      records.set(node.id,record);host.append(row,children);return record;
    }
    async function expand(record) {
      treeMenu.close();setActive(record);
      if(!record.loaded){const nodes=await action('children',{nodeId:record.node.id});nodes.forEach(node=>addNode(node,record.children));
        if(!nodes.length)record.children.append(h('p',{class:'decompile__empty-folder',text:'空目录'}));record.loaded=true;}
      setExpanded(record,!record.expanded);status.textContent='就绪';
    }
    async function view(record) {
      treeMenu.close();
      if(selectedId&&codeCache.has(selectedId))codeCache.get(selectedId).scroll=editor.getScrollInfo();
      let data=codeCache.get(record.node.id);
      if(!data){data=await action('view',{nodeId:record.node.id});codeCache.set(record.node.id,data);while(codeCache.size>12)codeCache.delete(codeCache.keys().next().value);}
      selectedId=record.node.id;
      setActive(record);
      title.textContent=data.title;title.title=data.title;engine.textContent=`${data.engine} · ${data.notice}`;
      editor.setValue(data.text);editor.scrollTo(data.scroll?.left||0,data.scroll?.top||0);status.textContent='查看完成';
    }
    treeContent.append(h('p',{class:'archive-update__empty',text:'支持 class、JAR、WAR。内嵌 JAR 可继续展开。'}));
    disabled();requestAnimationFrame(()=>editor.refresh());
    const cleanup=()=>{disposed=true;errorDialog?.close();search.destroy();treeMenu.destroy();layout.destroy();resize.disconnect();unsubscribe();void action('release').catch(()=>{});};
    cleanup.deactivate=()=>{errorDialog?.close();treeMenu.close();layout.deactivate();};cleanup.activate=()=>{requestAnimationFrame(()=>editor.refresh());};
    return cleanup;
  }
};
