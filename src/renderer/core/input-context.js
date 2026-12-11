import { h } from './dom.js';
import { copyText } from './clipboard.js';
import { toast } from './toast.js';

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password']);

function isTextControl(node) {
  if (node instanceof HTMLTextAreaElement) return true;
  return node instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(node.type);
}

function isSelect(node) {
  return node instanceof HTMLSelectElement;
}

export function initInputContextActions() {
  let activeContext = null;

  const copyButton = h('button', {
    class: 'input-context-menu__item',
    type: 'button',
    role: 'menuitem',
    text: '复制'
  });
  const pasteButton = h('button', {
    class: 'input-context-menu__item',
    type: 'button',
    role: 'menuitem',
    text: '粘贴'
  });
  const menu = h(
    'div',
    { class: 'input-context-menu', role: 'menu', 'aria-label': '输入框操作', hidden: true },
    copyButton,
    pasteButton
  );
  document.body.appendChild(menu);

  const hideMenu = () => {
    menu.hidden = true;
    activeContext = null;
  };

  function openMenu(input, x, y, focusMenu = false) {
    activeContext = {
      input,
      start: input.selectionStart ?? input.value.length,
      end: input.selectionEnd ?? input.value.length
    };
    pasteButton.disabled = input.disabled || input.readOnly;
    menu.hidden = false;

    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8))}px`;
    if (focusMenu) copyButton.focus();
  }

  const restoreInput = (context) => {
    if (!context.input.isConnected) return;
    context.input.focus({ preventScroll: true });
    context.input.setSelectionRange(context.start, context.end);
  };

  copyButton.addEventListener('mousedown', (event) => event.preventDefault());
  pasteButton.addEventListener('mousedown', (event) => event.preventDefault());

  copyButton.addEventListener('click', () => {
    const context = activeContext;
    if (!context) return;
    const { input, start, end } = context;
    const selected = start !== end ? input.value.slice(start, end) : input.value;
    hideMenu();
    restoreInput(context);
    void copyText(selected, '已复制输入框内容');
  });

  pasteButton.addEventListener('click', async () => {
    const context = activeContext;
    if (!context || context.input.disabled || context.input.readOnly) return;
    try {
      const text = await window.toolbox.clipboard.read();
      if (!text) {
        toast('剪贴板没有可粘贴的文本', { tone: 'warning' });
        return;
      }
      const { input, start, end } = context;
      if (activeContext !== context || !input.isConnected) return;
      input.setRangeText(text, start, end, 'end');
      hideMenu();
      restoreInput({ input, start: start + text.length, end: start + text.length });
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text }));
      toast('已粘贴到输入框', { tone: 'success' });
    } catch (error) {
      if (activeContext === context) hideMenu();
      toast(`粘贴失败：${error?.message || '剪贴板不可用'}`, { tone: 'error' });
    }
  });

  document.addEventListener('contextmenu', (event) => {
    const target = event.target;
    if (!isTextControl(target)) {
      hideMenu();
      return;
    }
    event.preventDefault();
    openMenu(target, event.clientX, event.clientY);
  });

  document.addEventListener('keydown', (event) => {
    const target = event.target;
    if (isTextControl(target) && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      event.preventDefault();
      const bounds = target.getBoundingClientRect();
      openMenu(target, bounds.left + 12, bounds.bottom + 4, true);
      return;
    }

    if (!isSelect(target) || !(event.ctrlKey || event.metaKey)) return;

    const key = event.key.toLowerCase();
    if (key === 'c') {
      const option = target.options[target.selectedIndex];
      if (!option) return;
      event.preventDefault();
      void copyText(option.textContent.trim(), '已复制下拉框选项');
    } else if (key === 'v') {
      event.preventDefault();
      void pasteSelectOption(target);
    }
  });

  document.addEventListener('pointerdown', (event) => {
    if (!menu.hidden && !menu.contains(event.target)) hideMenu();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault();
      const context = activeContext;
      hideMenu();
      if (context) restoreInput(context);
    }
  });

  window.addEventListener('blur', hideMenu);
  window.addEventListener('resize', hideMenu);
  window.addEventListener('scroll', hideMenu, true);

  async function pasteSelectOption(select) {
    try {
      const clipboardText = String(await window.toolbox.clipboard.read() || '').trim();
      if (!clipboardText) {
        toast('剪贴板没有可匹配的选项文本', { tone: 'warning' });
        return;
      }
      if (!select.isConnected || document.activeElement !== select) return;

      const normalized = (value) => String(value || '').trim().toLocaleLowerCase();
      const options = Array.from(select.options).filter((option) => !option.disabled);
      const option =
        options.find((item) => item.value === clipboardText) ||
        options.find((item) => item.textContent.trim() === clipboardText) ||
        options.find((item) => normalized(item.value) === normalized(clipboardText)) ||
        options.find((item) => normalized(item.textContent) === normalized(clipboardText));

      if (!option) {
        toast('剪贴板内容与当前下拉框选项不匹配', { tone: 'warning' });
        return;
      }

      select.value = option.value;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      toast(`已选择「${option.textContent.trim()}」`, { tone: 'success' });
    } catch (error) {
      toast(`读取剪贴板失败：${error?.message || '剪贴板不可用'}`, { tone: 'error' });
    }
  }
}
