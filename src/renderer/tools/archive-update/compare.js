import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { formatBytes } from '../../core/format.js';
import { showArchiveDiff } from './diff-view.js';

const labels = { added:'新增',removed:'删除',modified:'修改',equal:'相同' };
const button = (text,glyph,onclick,props={}) => h('button',{type:'button',class:'btn btn--sm',onclick,...props},icon(glyph,15),text);

export default {
  id:'jar-compare',title:'JAR 包对比',group:'更新工具',order:2,icon:'diff',keepAlive:true,
  description:'按文件名筛选两个 JAR 的差异，选择单个文件查看对比',keywords:['jar','对比','class','包'],
  async mount(container) {
    const api = window.toolbox.archiveUpdate;
    let state = await api.action('open',{kind:'compare'}), result = null, busy = false, disposed = false, diff = null, errorDialog = null;
    const action = (name,input={}) => api.action(name,{sessionId:state.sessionId,...input});
    const sources = h('div',{'data-testid':'compare-sources',class:'archive-update__files'});
    const target = h('div',{'data-testid':'compare-target',class:'archive-update__files'});
    const summary = h('p',{class:'archive-update__summary',text:'选择左右两个 JAR 后开始对比。'});
    const progress = h('p',{class:'archive-update__progress','aria-live':'polite',text:'只读对比，不修改原文件。'});
    const filter = h('input',{class:'input',type:'search',placeholder:'输入文件名或包内路径，例如 Sample.class','aria-label':'按文件名筛选',oninput:renderFiles});
    const status = h('select',{class:'select','aria-label':'差异类型',onchange:renderFiles},
      h('option',{value:'changed',text:'仅差异文件'}),h('option',{value:'all',text:'全部文件'}),
      ...Object.entries(labels).map(([value,text]) => h('option',{value,text})));
    const fileList = h('select',{class:'archive-compare__list',size:9,'aria-label':'选择对比文件','data-testid':'compare-files',onchange:renderSelection});
    const selected = h('div',{class:'archive-compare__selection'});
    const show = button('查看对比','diff',() => void operate(async () => {
      const data = await action('compare-diff',{name:fileList.value}); diff?.close(); diff = showArchiveDiff(data);
    }),{class:'btn btn--primary','data-testid':'compare-show'});
    const run = button('开始对比','diff',() => void operate(async () => {
      diff?.close(); result = await action('compare'); filter.value = ''; status.value = 'changed'; render();
      progress.textContent = '对比完成。请筛选并选中一个文件，再查看差异。';
    }),{class:'btn btn--primary','data-testid':'compare-run'});
    const leftButtons = controls('sources'), rightButtons = controls('target');
    const results = h('section',{class:'card card--pad archive-compare__results',hidden:true},
      h('div',{class:'archive-update__section-head'},h('h2',{text:'选择需要查看的文件'}),summary),
      h('div',{class:'archive-compare__filters'},h('label',{},'文件名筛选',filter),h('label',{},'显示范围',status)),
      fileList,selected,h('div',{class:'archive-update__execution'},show));
    const page = h('div',{class:'page page--wide archive-update-page archive-compare-page'},
      h('header',{class:'page-head'},h('div',{class:'page-head__main'},h('span',{class:'page-head__icon page-head__icon--blue'},icon('diff',20)),
        h('div',{},h('h1',{text:'JAR 包对比'}),h('p',{text:'先对比包内文件，再按文件名筛选并查看单个文件的差异。'})))),
      h('div',{class:'archive-update__imports'},
        h('section',{class:'card card--pad'},h('div',{class:'archive-update__section-head'},h('h2',{text:'左侧 JAR 包'}),h('span',{class:'panel__spacer'}),...leftButtons),sources),
        h('section',{class:'card card--pad'},h('div',{class:'archive-update__section-head'},h('h2',{text:'右侧 JAR 包'}),h('span',{class:'panel__spacer'}),...rightButtons),target)),
      h('div',{class:'archive-compare__start'},progress,run),results);
    container.append(page);
    const unsubscribe = api.onProgress(message => { if (!disposed && message.sessionId === state.sessionId) progress.textContent = message.message; });
    function popup(message) {
      errorDialog?.close(); errorDialog?.remove();
      const dialog = h('dialog',{class:'archive-choice',role:'alertdialog','aria-label':'JAR 文件错误'},
        h('h2',{text:'无法读取 JAR 文件'}),h('p',{text:message}),
        h('div',{class:'archive-choice__actions'},button('确定','check',() => dialog.close(),{class:'btn btn--primary'})));
      dialog.addEventListener('close',() => { dialog.remove(); if(errorDialog === dialog) errorDialog = null; },{once:true});
      document.body.append(dialog); errorDialog = dialog; dialog.showModal();
    }
    async function operate(fn) {
      if (busy || disposed) return;
      busy = true; disabled();
      try { await fn(); }
      catch (error) { progress.textContent = error.message; if (!disposed) popup(error.message); }
      finally { busy = false; if (!disposed) disabled(); }
    }
    function controls(side) {
      const change = name => void operate(async () => {
        const next = await action(name,{side});
        if (next.revision !== state.revision) { state = next; result = null; diff?.close(); render(); progress.textContent = '文件选择已更新，请选择左右 JAR 后开始对比。'; }
      });
      return [button('选择 JAR','folder',() => change('pick'),{'data-testid':`compare-pick-${side}`}),
        button('撤销导入','undo',() => change('undo'),{'data-testid':`compare-undo-${side}`}),
        button('清空','trash',() => change('clear'),{'data-testid':`compare-clear-${side}`})];
    }
    function disabled() {
      for (const node of page.querySelectorAll('button,input,select')) node.disabled = busy;
      run.disabled = busy || !state.sources.length || !state.target;
      leftButtons[1].disabled = busy || !state.canUndoSources; rightButtons[1].disabled = busy || !state.canUndoTarget;
      leftButtons[2].disabled = busy || !state.sources.length; rightButtons[2].disabled = busy || !state.target;
      show.disabled = busy || !fileList.value;
    }
    function renderPath(host,path,info) {
      host.replaceChildren();
      if (!path) { host.append(h('p',{class:'archive-update__empty',text:'选择一个有效的 .jar 文件，支持撤销导入及重新选择。'})); return; }
      host.append(h('div',{class:'archive-update__path'},h('span',{class:'archive-update__path-label',text:'完整路径'}),h('code',{text:path,title:path}),
        button('打开所在目录','external',() => void operate(() => action('reveal',{path})))),
        h('p',{class:'archive-update__file-meta',text:`${info.entryCount} 个文件 · ${formatBytes(info.size)}`}));
    }
    function render() {
      renderPath(sources,state.sources[0],state.sourceInfo); renderPath(target,state.target,state.targetInfo);
      results.hidden = !result;
      summary.textContent = result ? Object.entries(labels).map(([key,label]) => `${label} ${result.summary[key]}`).join(' · ') : '';
      renderFiles(); disabled();
    }
    function renderFiles() {
      const old = fileList.value, term = filter.value.trim().toLowerCase();
      const items = (result?.items || []).filter(item => item.name.toLowerCase().includes(term)
        && (status.value === 'all' || status.value === 'changed' && item.status !== 'equal' || item.status === status.value));
      fileList.replaceChildren(...items.map(item => h('option',{value:item.name,text:`[${labels[item.status]}] ${item.name}`,title:item.name})));
      fileList.value = items.some(item => item.name === old) ? old : '';
      fileList.dataset.count = String(items.length);
      renderSelection();
    }
    function renderSelection() {
      const item = result?.items.find(item => item.name === fileList.value);
      selected.replaceChildren(item ? h('code',{text:item.name}) : h('p',{text:fileList.options.length ? `筛选到 ${fileList.options.length} 个文件，请选中一个文件后点击“查看对比”。` : '当前筛选范围内没有文件。'}));
      if(item) selected.append(h('p',{text:`${labels[item.status]} · 左侧 ${item.leftSize == null ? '不存在' : formatBytes(item.leftSize)} · 右侧 ${item.rightSize == null ? '不存在' : formatBytes(item.rightSize)}`}));
      show.disabled = busy || !item;
    }
    render();
    const cleanup = () => { disposed = true; diff?.close(); errorDialog?.close(); unsubscribe(); void action('release').catch(() => {}); };
    cleanup.deactivate = () => { diff?.close(); errorDialog?.close(); };
    return cleanup;
  }
};
