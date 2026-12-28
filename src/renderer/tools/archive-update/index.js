import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { formatBytes } from '../../core/format.js';
import { showArchiveDiff } from './diff-view.js';

const baseName = path => String(path).split(/[\\/]/).at(-1);
const button = (label,glyph,fn,extra = {}) => h('button', { class:'btn btn--sm',type:'button',onclick:fn,...extra },icon(glyph,15),label);

function updateTool(kind) {
  const title = `更新 ${kind.toUpperCase()} 包`;
  return { id:`update-${kind}`, title,group:'更新工具',icon:'box',order:kind === 'jar' ? 3 : 4,keepAlive:true,
    description:kind === 'jar' ? '按类名匹配并更新 JAR，查看更新前后差异' : '更新 WAR 中的 class 或整 JAR，保留旧包快照',
    keywords:[kind,'class','更新','包','字节码'],
    async mount(container) {
      const api = window.toolbox.archiveUpdate;
      let state = await api.action('open',{ kind });
      let busy = false, disposed = false, plan = null, result = null, diff = null, closeChoice = null;
      const sourceList = h('div',{ class:'archive-update__files','data-testid':'update-sources' });
      const targetList = h('div',{ class:'archive-update__files','data-testid':'update-target' });
      const resultHost = h('section',{ class:'card card--pad archive-update__result',hidden:true,'data-testid':'update-result' });
      const planBody = h('tbody');
      const summary = h('span',{ class:'archive-update__summary',text:'选择两侧文件后生成计划' });
      const progress = h('p',{ class:'archive-update__progress','aria-live':'polite',text:'就绪' });
      const runtime = h('span',{ class:'archive-update__runtime',text:'正在检查 Java 核心…' });
      const mode = h('select',{ class:'select','aria-label':'输出模式' },
        h('option',{ value:'patched',text:'生成新包（默认）' }),h('option',{ value:'overwrite',text:'备份后覆盖原包' }));
      const inputMode = h('select',{ class:'select','aria-label':'WAR 更新方式',onchange:() => void operate(async () => { state = await action('mode',{ mode:inputMode.value }); resetPlan(); render(); }) },
        h('option',{ value:'class',text:'Class 更新' }),h('option',{ value:'jar',text:'整 JAR 更新' }));
      const generate = button('生成更新计划','refresh',() => void operate(async () => {
        plan = await action('plan'); result = null; render();
        for (const item of plan.items.filter(item => item.manualJarDecision && item.unresolved)) {
          const chosen = await chooseDestination(item,true);
          if (!chosen || disposed) break;
          plan = await action('select',{ itemId:item.id,candidateId:chosen }); render();
        }
      }),{ class:'btn btn--primary','data-testid':'update-plan' });
      const execute = button('执行更新','check',() => void operate(async () => {
        const value = await action('execute',{ mode:mode.value });
        if (value) { result = value; plan.executed = true; render(); toast('包更新完成',{ tone:'success' }); }
      }),{ class:'btn btn--primary','data-testid':'update-execute' });
      const errors = h('p',{ class:'archive-update__error',role:'alert',hidden:true });
      const leftButtons = controls('sources'), rightButtons = controls('target');
      const page = h('div',{ class:'page page--wide archive-update-page',dataset:{ updateKind:kind } },
        h('header',{ class:'page-head' },h('div',{ class:'page-head__main' },h('span',{ class:'page-head__icon page-head__icon--blue' },icon('box',20)),
          h('div',{},h('h1',{text:title}),h('p',{text:kind === 'jar' ? '选择 class 与目标 JAR，按完整类名定位更新。' : '选择 Class 更新或整 JAR 更新，先核对落点，再执行。'}))),runtime),
        kind === 'war' ? h('div',{ class:'archive-update__mode' },h('label',{},'更新方式',inputMode)) : null,
        h('div',{ class:'archive-update__imports' },
          h('section',{ class:'card card--pad' },h('div',{class:'archive-update__section-head'},h('h2',{text:'待更新文件'}),h('span',{class:'panel__spacer'}),...leftButtons),sourceList),
          h('section',{ class:'card card--pad' },h('div',{class:'archive-update__section-head'},h('h2',{text:`目标 ${kind.toUpperCase()} 包`}),h('span',{class:'panel__spacer'}),...rightButtons),targetList)),
        h('section',{ class:'card card--pad archive-update__plan' },h('div',{class:'archive-update__section-head'},h('h2',{text:'更新计划'}),summary,h('span',{class:'panel__spacer'}),generate),
          h('div',{class:'archive-update__table-scroll'},h('table',{class:'archive-update__table'},h('thead',{},h('tr',{},...['源文件 / 完整类名','更新动作','包内路径 / 冲突落点','版本与提示','差异'].map(text => h('th',{text})))),planBody)),
          errors,h('div',{class:'archive-update__execution'},mode,execute),progress),resultHost);
      container.append(page);
      const unsubscribe = api.onProgress(message => { if (message.sessionId === state.sessionId && !disposed) progress.textContent = message.message; });
      function action(name,input = {}) { return api.action(name,{ sessionId:state.sessionId,...input }); }
      async function operate(fn) {
        if (busy || disposed) return;
        busy = true; errors.hidden = true; renderDisabled();
        try { await fn(); }
        catch (error) { errors.textContent = error.message; errors.hidden = false; progress.textContent = '操作未完成，请检查提示。'; }
        finally { busy = false; if (!disposed) renderDisabled(); }
      }
      function resetPlan() { plan = null; result = null; diff?.close(); diff = null; }
      function controls(side) {
        return [
          button('选择文件','folder',() => void operate(async () => { const next = await action('pick',{side}); if (JSON.stringify(next) !== JSON.stringify(state)) { state = next; resetPlan(); render(); } }),{ 'data-testid':`update-pick-${side}` }),
          button('撤销导入','undo',() => void change('undo',side),{ 'data-testid':`update-undo-${side}` }),
          button('清空','trash',() => void change('clear',side),{ 'data-testid':`update-clear-${side}` })
        ];
      }
      async function change(name,side) { await operate(async () => { state = await action(name,{side}); resetPlan(); render(); }); }
      function filePath(label,path) {
        return h('div',{class:'archive-update__path'},h('span',{class:'archive-update__path-label',text:label}),
          h('code',{text:path,title:path}),button('打开所在目录','external',() => void operate(async () => { await action('reveal',{path}); }),{ title:path,'aria-label':`打开${label}所在目录` }));
      }
      function renderDisabled() {
        for (const node of page.querySelectorAll('button,select')) node.disabled = busy;
        leftButtons[1].disabled = busy || !state.canUndoSources;
        rightButtons[1].disabled = busy || !state.canUndoTarget;
        leftButtons[2].disabled = busy || !state.sources.length;
        rightButtons[2].disabled = busy || !state.target;
        generate.disabled = busy || !state.sources.length || !state.target;
        execute.disabled = busy || !plan?.canExecute || Boolean(plan?.executed);
        for (const item of plan?.items || []) {
          const row = planBody.querySelector(`[data-item-id="${item.id}"]`);
          const compare = row?.querySelector('[data-diff-item]'); if (compare) compare.disabled = busy || !item.diffable;
          const destination = row?.querySelector('[data-destination]'); if (destination) destination.disabled = busy || Boolean(plan.executed);
        }
      }
      function render() {
        inputMode.value = state.inputMode;
        sourceList.replaceChildren(...(state.sourceInfo?.sources || []).map(source => h('div',{class:'archive-update__source'},
          filePath('源文件',source.path),h('p',{class:'archive-update__file-meta',text:source.kind === 'class' ? `${source.class.fqn} · ${source.class.javaVersion} · ${formatBytes(source.size)}` : `${source.classCount} 个类 · ${formatBytes(source.size)}`}),
          ...source.autoSiblings?.map(sibling => h('div',{class:'archive-update__sibling'},filePath('自动收集的内部类',sibling.path))) || [])));
        if (!state.sources.length) sourceList.append(h('div',{class:'archive-update__empty',text:`点击“选择文件”导入${state.inputMode === 'jar' ? ' JAR 包' : '一个或多个 .class'}。可撤销上次导入或清空后重新选择。`}));
        targetList.replaceChildren(...(state.target ? [filePath('更新前目标包',state.target),
          h('p',{class:'archive-update__file-meta',text:`${state.targetInfo?.classCount || 0} 个类 · ${formatBytes(state.targetInfo?.size || 0)}${kind === 'war' ? ` · ${state.targetInfo?.nestedJars.length || 0} 个内嵌 JAR` : ''}`})] : [h('div',{class:'archive-update__empty',text:`选择需要更新的 .${kind} 文件。原包在执行前保持不变。`})]));
        const items = plan?.items || [];
        summary.textContent = plan ? `${items.length} 项 · ${plan.summary.unresolved} 项待确认 · ${plan.summary.blocked} 项阻断${plan.executed ? ' · 已更新' : ''}` : '选择两侧文件后生成计划';
        planBody.replaceChildren(...items.map(item => {
          const location = item.unresolved ? '请选择落点' : item.destination?.display || '未匹配';
          const choose = item.candidates.length > 1 || item.manualJarDecision || item.unresolved ? button(item.manualJarDecision ? '选择覆盖或增加' : '选择落点','folder',() => void operate(async () => {
            const chosen = await chooseDestination(item,item.manualJarDecision); if (chosen) { plan = await action('select',{itemId:item.id,candidateId:chosen}); render(); }
          }),{ 'data-destination':item.id }) : null;
          return h('tr',{ dataset:{itemId:item.id} },
            h('td',{},h('strong',{text:item.sourceName}),h('code',{text:item.fqn || '整 JAR 包'}),item.autoCollected ? h('small',{text:'自动收集内部类'}) : null),
            h('td',{text:item.unresolved ? '待确认' : item.actionLabel}),
            h('td',{},h('code',{text:location}),choose),
            h('td',{},h('span',{text:`${item.oldJava || '新增'} → ${item.sourceJava || '见包内容'}`}),...item.warnings.map(warning => h('p',{class:'archive-update__warning',text:warning.message}))),
            h('td',{},button('对比','diff',() => void operate(async () => { const data = await action('diff',{itemId:item.id}); diff?.close(); diff = showArchiveDiff(data); }),{ title:'查看更新前后对比','data-diff-item':item.id })));
        }));
        if (!items.length) planBody.append(h('tr',{},h('td',{colspan:5,class:'archive-update__empty',text:'尚未生成更新计划。'})));
        resultHost.hidden = !result;
        resultHost.replaceChildren();
        if (result) {
          resultHost.append(h('h2',{text:'更新完成'}),h('p',{text:result.verification.message}),
            filePath('更新前目标包',result.targetPath),filePath('更新后输出包',result.outputPath),
            ...(result.backupPath ? [filePath('原包备份',result.backupPath)] : []),
            h('p',{class:'archive-update__file-meta',text:result.mode === 'overwrite' ? '已备份并覆盖。更新前内容保存在备份包；上方仍可查看更新前后的快照。' : '新包已生成，原包保持不变；上方仍可查看更新前后的快照。'}));
          const compatibility = result.compatibility;
          if (compatibility) resultHost.append(h('details',{},h('summary',{text:'静态兼容性检查报告'}),h('pre',{class:'archive-update__compatibility',text:JSON.stringify(compatibility,null,2)})));
        }
        renderDisabled();
      }
      function chooseDestination(item,manual) {
        return new Promise(resolve => {
          const select = h('select',{class:'select','aria-label':'选择更新落点'},h('option',{value:'',text:'请选择…'}),
            ...item.candidates.map(candidate => h('option',{value:candidate.candidateId,text:`${candidate.strategy === 'default-new' ? '增加新 JAR：' : manual ? '覆盖已有 JAR：' : ''}${candidate.display}${candidate.signed ? '（签名包，不可更新）' : ''}`})));
          const dialog = h('dialog',{class:'archive-choice','aria-label':manual ? 'JAR 未匹配：选择覆盖或增加' : '选择匹配落点'});
          const confirm = button('确认选择','check',() => finish(select.value),{class:'btn btn--primary',disabled:true});
          const finish = value => { closeChoice = null; dialog.close(); dialog.remove(); resolve(value || null); };
          closeChoice = () => finish(null);
          select.addEventListener('change',() => { const candidate = item.candidates.find(c => c.candidateId === select.value); confirm.disabled = !candidate || candidate.signed; });
          dialog.addEventListener('cancel',event => { event.preventDefault(); finish(null); });
          dialog.append(h('h2',{text:manual ? '未找到对应 JAR' : '发现多个匹配位置'}),
            h('p',{text:manual ? `${item.sourceName} 未在 WAR 中按名称匹配。请选择覆盖一个已有 JAR，或作为新 JAR 增加。` : `请为 ${item.fqn || item.sourceName} 选择包内位置。`}),select,
            h('div',{class:'archive-choice__actions'},button('暂不选择','close',() => finish(null)),confirm));
          document.body.append(dialog); dialog.showModal();
        });
      }
      render();
      await operate(async () => { const info = await action('runtime'); runtime.textContent = `Java ${info.javaVersion} · ${info.cfr.available ? 'CFR 已就绪' : 'javap 模式'}`; });
      const cleanup = () => { disposed = true; closeChoice?.(); diff?.close(); unsubscribe(); void action('release').catch(() => {}); };
      cleanup.deactivate = () => { closeChoice?.(); diff?.close(); diff = null; };
      return cleanup;
    }
  };
}
export const jarUpdate = updateTool('jar');
export const warUpdate = updateTool('war');
