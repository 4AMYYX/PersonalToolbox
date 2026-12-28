import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { compareTexts, inlineSegments } from '../../../shared/diff/index.js';

/** Read-only class snapshots; decorations and scrolling never alter class bytes. */
export function showArchiveDiff(data) {
  const leftHost = h('div', { class: 'archive-diff__editor' });
  const rightHost = h('div', { class: 'archive-diff__editor' });
  const count = h('span', { class: 'archive-diff__count', 'aria-live': 'polite' });
  const syncInput = h('input', { type: 'checkbox', checked: true });
  const dialog = h('dialog', { class: 'archive-diff', 'aria-label': data.comparison ? 'JAR 文件对比' : '更新前后对比' });
  let active = -1, syncing = false;
  const left = window.CodeMirror(leftHost, { value: data.oldText || '', readOnly: true, lineNumbers: true, lineWrapping: false, viewportMargin: 10, screenReaderLabel: data.leftLabel || '更新前的内容' });
  const right = window.CodeMirror(rightHost, { value: data.newText || '', readOnly: true, lineNumbers: true, lineWrapping: false, viewportMargin: 10, screenReaderLabel: data.rightLabel || '更新后的内容' });
  const result = compareTexts(data.oldText || '', data.newText || '');
  const decorations = [];
  const node = (text, glyph, click) => h('button', { class: 'btn btn--sm', type: 'button', onclick: click }, icon(glyph,15), text);
  function navigate(direction) {
    if (!result.hunks.length) return;
    active = (active + direction + result.hunks.length) % result.hunks.length;
    const hunk = result.hunks[active];
    left.scrollIntoView({ line: Math.min(hunk.leftStart,left.lineCount()-1), ch: 0 }, 70);
    right.scrollIntoView({ line: Math.min(hunk.rightStart,right.lineCount()-1), ch: 0 }, 70);
    count.textContent = `第 ${active+1} / ${result.hunks.length} 处差异`;
  }
  const prev = node('上一处','arrow-up',() => navigate(-1));
  const next = node('下一处','arrow-down',() => navigate(1));
  prev.disabled = next.disabled = !result.hunks.length;
  const close = () => { dialog.close(); };
  dialog.append(h('header', { class: 'archive-diff__head' }, h('div', {},
    h('h2', { text: data.title || '更新前后对比' }), h('p', { text: `${data.engine} · ${data.notice || '反编译结果仅供审阅，不参与写包'}` })),
    h('span', { class: 'panel__spacer' }), h('button', { class: 'icon-btn', type: 'button', title: data.comparison ? '返回文件选择' : '返回更新界面', 'aria-label': '关闭对比', onclick: close }, icon('close',19))),
    h('div', { class: 'archive-diff__toolbar' }, prev,next,count,
      h('label', { class: 'checkbox' }, syncInput,'同步滚动'),
      data.fallback ? h('span', { class: 'archive-update__warning', text: data.fallbackReason || '当前使用 javap 回退结果' }) : null),
    h('div', { class: 'archive-diff__panes' },
      h('section', {}, h('h3', { text: data.leftLabel || '更新前', title: data.oldTitle }), leftHost),
      h('section', {}, h('h3', { text: data.rightLabel || '更新后', title: data.newTitle }), rightHost)));
  document.body.append(dialog); dialog.showModal();left.refresh();right.refresh();
  count.textContent = result.hunks.length ? `共 ${result.hunks.length} 处差异` : '内容相同';
  // Visual gaps align unchanged lines without modifying document text or line numbers.
  for(const [side,editor] of [['left',left],['right',right]]) {
    let missing=0,previous=-1;
    const gap=()=>{if(!missing)return;const element=h('div',{class:'archive-diff__gap',style:{height:`${missing*22}px`}});const widget=editor.addLineWidget(Math.max(0,previous),element,{above:previous<0,coverGutter:false,noHScroll:true});decorations.push(()=>widget.clear());missing=0;};
    for(const row of result.rows){const no=row[side==='left'?'leftNo':'rightNo'];if(no==null)missing++;else{gap();previous=no-1;}}gap();
  }
  for (const row of result.rows.slice(0, 20000)) {
    if (row.type === 'equal' || row.type === 'ignored') continue;
    for (const [side,editor] of [['left',left],['right',right]]) {
      const no = row[side === 'left' ? 'leftNo' : 'rightNo'];
      if (no == null) continue;
      const line = no-1, style = `cm-diff-${row.type}`;
      const handle = editor.addLineClass(line,'background',style);
      decorations.push(() => editor.removeLineClass(handle,'background',style));
      if (row.type === 'mod' && row.leftText !== null && row.rightText !== null) {
        let offset = 0;
        for (const segment of inlineSegments(row.leftText,row.rightText)[side]) {
          const end = offset + segment.text.length;
          if (segment.type !== 'equal' && end > offset) {
            const mark = editor.markText({ line,ch:offset },{ line,ch:end },{ className:'cm-diff-inline' });
            decorations.push(() => mark.clear());
          }
          offset = end;
        }
      }
    }
  }
  for (const [from,to] of [[left,right],[right,left]]) from.on('scroll', () => {
    if (!syncInput.checked || syncing) return;
    const source = from.getScrollInfo(), target = to.getScrollInfo();
    if (Math.abs(source.top-target.top)<1 && Math.abs(source.left-target.left)<1) return;
    syncing = true;
    to.scrollTo(source.left,source.top);
    syncing = false;
  });
  const resize = new ResizeObserver(() => { left.refresh(); right.refresh(); });
  dialog.addEventListener('close', () => { resize.disconnect(); decorations.forEach(clear => clear()); dialog.remove(); }, { once:true });
    resize.observe(leftHost); resize.observe(rightHost);
  requestAnimationFrame(() => { left.refresh(); right.refresh(); });
  return { close };
}
