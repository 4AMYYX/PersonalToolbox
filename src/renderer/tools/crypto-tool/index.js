import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { copyText } from '../../core/clipboard.js';
import { toast } from '../../core/toast.js';
import { ALGORITHMS, algorithmById, defaultParameters } from '../../../shared/crypto/catalog.js';

const states = {
  encrypt: { input: '', inputFormat: 'utf8', steps: [], nextId: 1 },
  decrypt: { input: '', inputFormat: 'utf8', steps: [], nextId: 1 }
};
const groups = {
  encrypt: ['摘要','SHA-2','SHA-3','SHAKE','Keccak','国密摘要','编码','对称加密','非对称加密','数字签名'],
  decrypt: ['解码','对称加密','非对称加密','数字签名']
};
const choices = {
  format: [['base64','Base64'],['hex','Hex'],['base64url','Base64URL']],
  keyFormat: [['hex','Hex'],['base64','Base64'],['utf8','UTF-8']],
  ivFormat: [['hex','Hex'],['base64','Base64'],['utf8','UTF-8']],
  letterCase: [['lower','小写'],['upper','大写']],
  variant: [['standard','标准'],['url','URL 安全']],
  slice: [['middle','中间'],['first','前面'],['last','后面']],
  mode: [['gcm','GCM'],['cbc','CBC'],['ctr','CTR'],['ecb','ECB']],
  padding: [['pkcs7','PKCS#7'],['none','无填充']],
  rsaPadding: [['oaep','OAEP'],['pkcs1','PKCS#1 v1.5']],
  signPadding: [['pss','PSS'],['pkcs1','PKCS#1 v1.5']],
  hash: [['sha256','SHA-256'],['sha384','SHA-384'],['sha512','SHA-512'],['sha224','SHA-224'],['sha1','SHA-1']],
  order: [['c1c3c2','C1C3C2'],['c1c2c3','C1C2C3']],
  keyBits: [['2048','2048'],['3072','3072'],['4096','4096']],
  source: [['','自动使用上一步'],['text','显示文本'],['bytes','原始字节']]
};
function createPage(page) {
  return {
    id: 'crypto-' + page, title: page === 'encrypt' ? '加密' : '解密', group: '加解密工具',
    icon: page === 'encrypt' ? 'lock' : 'key', order: page === 'encrypt' ? 50 : 51,
    shortcut: page === 'encrypt' ? 6 : 7, description: page === 'encrypt' ? '摘要、编码、加密和签名' : '解码、解密和验签',
    keywords: ['crypto','加解密工具',page,'AES','RSA','国密'],
    mount(container) { return mountCrypto(container, page); }
  };
}
function mountCrypto(container, page) {
  const state = states[page];
  let disposed = false, timer = null, generation = 0, lastResults = [];
  const search = h('input', { class: 'input crypto-search', type: 'search', placeholder: '搜索算法', 'aria-label': '搜索算法' });
  const cards = h('div', { class: 'crypto-catalog' });
  const input = h('textarea', { class: 'crypto-input code', spellcheck: 'false', placeholder: page === 'encrypt' ? '输入需要处理的内容…' : '输入密文或编码内容…' });
  input.value = state.input;
  const formatSelect = h('select', { class: 'select crypto-inline', 'aria-label': '输入格式' },
    ...[['utf8','UTF-8'],['hex','Hex'],['base64','Base64'],['base64url','Base64URL']].map(([v,l]) => h('option', { value: v, text: l })));
  formatSelect.value = state.inputFormat;
  const section = (title, ...children) => h('section', { class: 'crypto-section' }, h('div', { class: 'crypto-section__head' }, h('h2', { text: title })), ...children);
  const stepsHost = h('div', { class: 'crypto-steps' });
  const stepLinks = h('div', { class: 'crypto-step-nav__links' });
  const catalogSection = section('选择算法', search, cards);
  const stepNav = h('nav', { class: 'crypto-step-nav', 'aria-label': '计算步骤导航' },
    h('span', { class: 'crypto-step-nav__label', text: '步骤' }), stepLinks,
    h('button', { class: 'crypto-step-nav__add', type: 'button', title: '选择算法', 'aria-label': '选择算法',
      onclick: () => scrollToElement(catalogSection) }, '+'));
  let activeStepId = null, scrollFrame = 0;
  const finalOutput = h('textarea', { class: 'crypto-output code', readOnly: true, 'aria-label': '最终结果' });
  const status = h('span', { class: 'crypto-status', role: 'status' });
  const finalCopy = h('button', { class: 'btn btn--sm', type: 'button', onclick: () => copyText(finalOutput.value, '结果已复制') }, icon('copy', 15), '复制结果');
  const pageRoot = h('div', { class: 'page page--wide crypto-page' },
    h('header', { class: 'page-head' }, h('div', { class: 'page-head__main' },
      h('span', { class: 'page-head__icon page-head__icon--blue' }, icon(page === 'encrypt' ? 'lock' : 'key', 20)),
      h('div', {}, h('h1', { text: page === 'encrypt' ? '加密' : '解密' }),
        h('p', { text: page === 'encrypt' ? '选择算法，组合摘要、编码、加密和签名步骤。' : '选择算法，组合解码、解密和验签步骤。' })))),
    stepNav, catalogSection,
    section(page === 'encrypt' ? '原始输入' : '待解密内容',
      h('div', { class: 'crypto-field-actions' }, formatSelect, h('button', { class: 'icon-btn', type: 'button', title: '清空输入', 'aria-label': '清空输入', onclick: () => { input.value = ''; state.input = ''; schedule(); input.focus(); } }, icon('trash', 16))), input),
    section('计算步骤', h('button', { class: 'btn btn--sm btn--ghost', type: 'button', text: '清空步骤', onclick: () => { state.steps = []; renderSteps(); schedule(); } }), stepsHost),
    section('最终结果', h('div', { class: 'crypto-field-actions' }, status, finalCopy), finalOutput));
  container.appendChild(pageRoot);
  const scrollView = pageRoot.closest('.view');
  function scrollToElement(element, offsetNav = true) {
    if (!scrollView || !element) return;
    const offset = offsetNav ? stepNav.getBoundingClientRect().height + 12 : 12;
    scrollView.scrollTo({ top: scrollView.scrollTop + element.getBoundingClientRect().top -
      scrollView.getBoundingClientRect().top - offset, behavior: 'instant' });
    updateActiveStep();
  }
  function setActiveStep(id) {
    if (activeStepId === id) return;
    activeStepId = id;
    for (const link of stepLinks.querySelectorAll('button')) {
      const active = Number(link.dataset.stepId) === id;
      link.classList.toggle('is-active', active);
      if (active) {
        link.setAttribute('aria-current', 'step');
        const bounds = link.getBoundingClientRect(), viewport = stepLinks.getBoundingClientRect();
        if (bounds.left < viewport.left) stepLinks.scrollLeft += bounds.left - viewport.left;
        else if (bounds.right > viewport.right) stepLinks.scrollLeft += bounds.right - viewport.right;
      } else link.removeAttribute('aria-current');
    }
  }
  function updateActiveStep() {
    scrollFrame = 0;
    const nodes = [...stepsHost.querySelectorAll('.crypto-step')];
    if (!nodes.length || !scrollView) return;
    const threshold = scrollView.getBoundingClientRect().top + stepNav.getBoundingClientRect().height + 16;
    let current = nodes[0];
    if (scrollView.scrollTop > 0 && scrollView.scrollTop + scrollView.clientHeight >= scrollView.scrollHeight - 2) {
      current = nodes.at(-1);
    } else {
      for (const node of nodes) {
        if (node.getBoundingClientRect().top > threshold) break;
        current = node;
      }
    }
    setActiveStep(Number(current.dataset.stepId));
  }
  function onScroll() {
    if (document.hidden) { updateActiveStep(); return; }
    if (!scrollFrame) scrollFrame = requestAnimationFrame(updateActiveStep);
  }
  function renderStepNav() {
    activeStepId = null;
    stepLinks.replaceChildren(...state.steps.map((step, index) => h('button', {
      class: 'crypto-step-nav__link', type: 'button', dataset: { stepId: String(step.id) },
      onclick: () => {
        const node = stepsHost.querySelector(`[data-step-id="${step.id}"]`);
        setActiveStep(step.id); scrollToElement(node);
      }
    }, h('span', { class: 'crypto-step-nav__number', text: index + 1 }),
    h('span', { text: algorithmById(step.algorithm).name }))));
    if (!state.steps.length) stepLinks.appendChild(h('span', { class: 'crypto-muted', text: '尚未添加算法' }));
    else setActiveStep(state.steps[0].id);
  }
  scrollView?.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  function renderCards() {
    const query = search.value.trim().toLowerCase();
    cards.replaceChildren(...groups[page].map(group => {
      const list = ALGORITHMS.filter(a => a.page === page && a.group === group && (a.name + ' ' + a.group).toLowerCase().includes(query));
      if (!list.length) return null;
      return h('div', { class: 'crypto-group' }, h('h3', { text: group }),
        h('div', { class: 'crypto-cards' }, ...list.map(a => h('button', {
          class: 'crypto-card', type: 'button', title: '添加 ' + a.name,
          onclick: () => {
            if (state.steps.length >= 30) return toast('最多支持 30 个步骤', { tone: 'warning' });
            const parameters = defaultParameters(a.id);
            if (a.operation === 'sign' || a.operation === 'verify') parameters.padding = 'pss';
            state.steps.push({ id: state.nextId++, algorithm: a.id, parameters, source: '' });
            renderSteps(); schedule();
          }
        }, h('strong', { text: a.name }), h('span', { class: 'crypto-card__plus', text: '+' })))));
    }).filter(Boolean));
    if (!cards.childElementCount) cards.appendChild(h('p', { text: '没有匹配的算法' }));
  }
  function renderSteps() {
    renderStepNav();
    if (!state.steps.length) { stepsHost.replaceChildren(h('p', { class: 'crypto-muted', text: '点击算法卡片添加第一个步骤。' })); return; }
    stepsHost.replaceChildren(...state.steps.map((step, index) => {
      const a = algorithmById(step.algorithm);
      const form = h('div', { class: 'crypto-fields' });
      const result = h('textarea', { class: 'crypto-step-result code', readOnly: true, 'aria-label': '步骤 ' + (index + 1) + ' 结果' });
      const message = h('p', { class: 'crypto-step-message', role: 'status' });
      const action = (label, glyph, fn, disabled = false) => h('button', { class: 'icon-btn', type: 'button', title: label, 'aria-label': label, disabled, onclick: fn }, glyph);
      function changeOrder(delta) {
        const target = index + delta;
        if (target < 0 || target >= state.steps.length) return;
        [state.steps[index], state.steps[target]] = [state.steps[target], state.steps[index]];
        renderSteps(); schedule();
      }
      const head = h('div', { class: 'crypto-step__head' }, h('span', { class: 'crypto-step__number', text: index + 1 }),
        h('strong', { text: a.name }), h('span', { class: 'crypto-spacer' }),
        action('上移', '↑', () => changeOrder(-1), index === 0),
        action('下移', '↓', () => changeOrder(1), index === state.steps.length - 1),
        action('删除步骤', icon('trash', 15), () => { state.steps.splice(index, 1); renderSteps(); schedule(); }));
      function field(label, key, type = 'text', opts = null, extra = {}) {
        let control;
        const value = key === 'source' ? step.source : step.parameters[key] ?? '';
        if (opts) {
          control = h('select', { class: 'select', 'aria-label': label }, ...opts.map(([v,l]) => h('option', { value: v, text: l })));
          control.value = String(value);
        } else if (type === 'textarea') {
          control = h('textarea', { class: 'input crypto-key-input code', 'aria-label': label, spellcheck: 'false' }); control.value = value;
        } else {
          control = h('input', { class: 'input', type, 'aria-label': label, ...extra });
          if (type === 'checkbox') control.checked = value === true; else control.value = value;
        }
        control.addEventListener(opts || type === 'checkbox' ? 'change' : 'input', () => {
          const next = type === 'checkbox' ? control.checked : control.value;
          if (key === 'source') step.source = next; else step.parameters[key] = next;
          if (a.id === 'md5' && key === 'length' && Number(next) === 16) step.parameters.format = 'hex';
          if (['mode','format','padding','keyFormat','autoIv'].includes(key) || (key === 'length' && a.id === 'md5')) renderFields();
          schedule();
        });
        return h('label', { class: 'crypto-field' }, h('span', { text: label }), control);
      }
      function renderFields() {
        const p = step.parameters, fields = [];
        const select = (label, key, opts) => fields.push(field(label, key, 'text', opts || choices[key]));
        if (index > 0) select('输入来源', 'source');
        if (a.kind === 'digest') {
          select('输出格式', 'format', a.id === 'md5' && Number(p.length) === 16
            ? [['hex','Hex']] : choices.format.filter(([v]) => v !== 'base64url'));
          if (p.format === 'hex') select('大小写', 'letterCase');
          if (a.id === 'md5') {
            select('字符长度', 'length', [['32','32 位'],['16','16 位']]);
            if (Number(p.length) === 16) select('截取位置', 'slice');
          }
          if (a.id.startsWith('shake')) fields.push(field('输出字节数', 'length', 'number', null, { min: 1, max: 65536 }));
        } else if (a.kind === 'base64') {
          select('Base64 类型', 'variant');
          if (page === 'encrypt') fields.push(field('保留填充', 'padding', 'checkbox'));
        } else if (a.kind === 'hex') {
          if (page === 'encrypt') select('大小写', 'letterCase');
        } else if (a.kind === 'aes' || a.kind === 'sm4') {
          select('模式', 'mode', choices.mode.filter(([v]) => a.kind === 'aes' || v !== 'gcm'));
          fields.push(field('密钥格式', 'keyFormat', 'text', choices.keyFormat), field('密钥', 'key', 'password'));
          const reveal = h('button', { class: 'btn btn--sm btn--ghost', type: 'button', text: '显示密钥' });
          reveal.onclick = () => { const el = form.querySelector('[aria-label="密钥"]'); el.type = el.type === 'password' ? 'text' : 'password'; reveal.textContent = el.type === 'password' ? '显示密钥' : '隐藏密钥'; };
          fields.push(h('div', { class: 'crypto-field-actions' }, reveal, page === 'encrypt' ?
            h('button', { class: 'btn btn--sm', type: 'button', text: '生成密钥', onclick: () => {
              const bytes = globalThis.crypto.getRandomValues(new Uint8Array(a.kind === 'sm4' ? 16 : 32));
              p.key = Array.from(bytes, v => v.toString(16).padStart(2,'0')).join(''); p.keyFormat = 'hex'; renderFields(); schedule();
            } }) : null));
          if (p.mode !== 'ecb') {
            if (page === 'encrypt') fields.push(field('自动生成 IV', 'autoIv', 'checkbox'));
            if (page === 'decrypt' || !p.autoIv) { select('IV 格式', 'ivFormat'); fields.push(field('IV / Nonce', 'iv')); }
          }
          if (p.mode === 'gcm') { fields.push(field('附加认证数据 AAD', 'aad')); if (page === 'decrypt') fields.push(field('认证标签（Hex）', 'tag')); }
          if (['cbc','ecb'].includes(p.mode)) select('填充', 'padding');
          select('密文格式', 'format');
        } else if (a.kind === 'rsa' || a.kind === 'sm2') {
          const privateKey = a.operation === 'sign' || (!a.operation && page === 'decrypt');
          const keyField = field(privateKey ? '私钥' : '公钥', 'key', 'textarea');
          keyField.classList.add('crypto-field-wide');
          if (privateKey) {
            const keyArea = keyField.querySelector('textarea');
            keyArea.classList.add('crypto-secret');
            const revealKey = h('button', { class: 'btn btn--sm btn--ghost', type: 'button', text: '显示私钥', onclick: () => {
              const hidden = keyArea.classList.toggle('crypto-secret'); revealKey.textContent = hidden ? '显示私钥' : '隐藏私钥';
            } });
            fields.push(keyField, revealKey);
          } else fields.push(keyField);
          if (a.kind === 'rsa') {
            if (privateKey) fields.push(field('私钥密码', 'password', 'password'));
            select(a.operation ? '签名方式' : '填充方式', 'padding', a.operation ? choices.signPadding : choices.rsaPadding);
            if (p.padding !== 'pkcs1' || a.operation) select('摘要算法', 'hash');
          } else if (a.operation) fields.push(field('用户标识', 'userId'));
          else { select('密文顺序', 'order'); fields.push(field('保留 04 前缀', 'prefix', 'checkbox')); }
          select('结果 / 密文格式', 'format');
          if (a.operation === 'verify') fields.push(field('待验证签名', 'signature', 'textarea'));
          if (privateKey || page === 'encrypt') fields.push(h('div', { class: 'crypto-field-actions crypto-field-wide' },
            a.kind === 'rsa' ? field('密钥长度', 'keyBits', 'text', choices.keyBits) : null,
            h('button', { class: 'btn btn--sm', type: 'button', text: '生成密钥对', onclick: async () => {
              try {
                const keys = await window.toolbox.crypto.run('keys', { kind: a.kind, bits: Number(p.keyBits) });
                if (disposed || keys.cancelled) return;
                const dialog = h('div', { class: 'crypto-generated' },
                  h('label', {}, '公钥', h('textarea', { class: 'crypto-key-input code', readOnly: true, value: keys.publicKey })),
                  h('label', {}, '私钥', h('textarea', { class: 'crypto-key-input code crypto-secret', readOnly: true, value: keys.privateKey })),
                  h('button', { class: 'btn btn--sm btn--ghost', type: 'button', text: '显示私钥', onclick: event => {
                    const hidden = dialog.querySelectorAll('textarea')[1].classList.toggle('crypto-secret');
                    event.currentTarget.textContent = hidden ? '显示私钥' : '隐藏私钥';
                  } }),
                  h('button', { class: 'btn btn--sm', type: 'button', text: '复制公钥', onclick: () => copyText(keys.publicKey, '公钥已复制') }),
                  h('button', { class: 'btn btn--sm', type: 'button', text: '复制私钥', onclick: () => copyText(keys.privateKey, '私钥已复制') }),
                  h('button', { class: 'btn', type: 'button', text: '使用此密钥', onclick: () => { p.key = privateKey ? keys.privateKey : keys.publicKey; dialog.remove(); renderFields(); schedule(); } }),
                  h('button', { class: 'btn btn--ghost', type: 'button', text: '关闭', onclick: () => dialog.remove() }));
                form.querySelector('.crypto-generated')?.remove(); form.appendChild(dialog);
              } catch (e) { toast(e.message, { tone: 'error' }); }
            } })));
        }
        form.replaceChildren(...fields);
      }
      renderFields();
      return h('article', { class: 'crypto-step', dataset: { stepId: String(step.id) } }, head,
        h('details', { class: 'crypto-step__parameters', open: true }, h('summary', { text: '参数' }), form), message,
        h('div', { class: 'crypto-step__head' }, h('span', { text: '步骤结果' }), h('span', { class: 'crypto-spacer' }),
          action('复制步骤结果', icon('copy', 15), () => copyText(result.value, '步骤结果已复制'))), result);
    }));
    applyResults();
    onScroll();
  }
  function applyResults(error = null) {
    for (const node of stepsHost.querySelectorAll('.crypto-step')) {
      const id = Number(node.dataset.stepId), item = lastResults.find(r => r.id === id);
      node.querySelector('.crypto-step-result').value = item?.text || '';
      const msg = node.querySelector('.crypto-step-message');
      msg.textContent = error?.id === id ? error.message : '';
      msg.classList.toggle('is-error', error?.id === id);
    }
    finalOutput.value = !error && lastResults.length === state.steps.length ? lastResults.at(-1)?.text || '' : '';
  }
  function schedule() {
    clearTimeout(timer); const request = ++generation;
    lastResults = []; applyResults(); status.textContent = '';
    if (!state.steps.length) return;
    status.textContent = '计算中…';
    timer = setTimeout(async () => {
      try {
        const response = await window.toolbox.crypto.run('run', { input: state.input, inputFormat: state.inputFormat, steps: state.steps });
        if (disposed || request !== generation || response.cancelled) return;
        lastResults = response.results || []; applyResults(response.error);
        status.textContent = response.error ? '计算失败' : '计算完成';
      } catch (error) {
        if (disposed || request !== generation) return;
        status.textContent = error.message || '计算失败'; applyResults({ message: status.textContent });
      }
    }, 180);
  }
  input.addEventListener('input', () => { state.input = input.value; schedule(); });
  formatSelect.addEventListener('change', () => { state.inputFormat = formatSelect.value; schedule(); });
  search.addEventListener('input', renderCards);
  renderCards(); renderSteps(); schedule();
  return () => {
    disposed = true; generation++; clearTimeout(timer);
    scrollView?.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll);
    if (scrollFrame) cancelAnimationFrame(scrollFrame);
  };
}
export const encryptTool = createPage('encrypt');
export const decryptTool = createPage('decrypt');
