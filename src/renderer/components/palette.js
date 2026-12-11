import { h, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { findTools } from '../core/registry.js';

export function createPalette({ onSelect }) {
  const input = h('input', {
    class: 'palette__input',
    type: 'text',
    placeholder: '搜索工具，例如：京东、JSON、设置…',
    spellcheck: 'false',
    autocomplete: 'off'
  });
  const listNode = h('div', { class: 'palette__list', role: 'listbox' });

  const overlay = h(
    'div',
    { class: 'palette-overlay', hidden: true },
    h(
      'div',
      { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': '快速跳转' },
      h('div', { class: 'palette__search' }, icon('search', 18), input, h('kbd', { text: 'Esc' })),
      listNode,
      h(
        'div',
        { class: 'palette__foot' },
        h('span', {}, h('kbd', { text: '↑↓' }), ' 选择'),
        h('span', {}, h('kbd', { text: 'Enter' }), ' 打开'),
        h('span', {}, h('kbd', { text: 'Ctrl K' }), ' 关闭')
      )
    )
  );

  document.body.appendChild(overlay);

  let matches = [];
  let activeIndex = 0;
  let closeTimer = null;

  function setActive(index) {
    if (!matches.length) return;
    activeIndex = (index + matches.length) % matches.length;
    const items = Array.from(listNode.querySelectorAll('.palette__item'));
    items.forEach((item, itemIndex) => {
      const active = itemIndex === activeIndex;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) item.scrollIntoView({ block: 'nearest' });
    });
  }

  function choose(tool) {
    close();
    onSelect(tool.id);
  }

  function render(query) {
    matches = findTools(query).slice(0, 12);
    activeIndex = 0;
    clear(listNode);

    if (!matches.length) {
      listNode.appendChild(h('div', { class: 'palette__empty', text: '没有匹配的工具，换个关键词试试' }));
      return;
    }

    matches.forEach((tool) => {
      const item = h(
        'button',
        {
          class: 'palette__item',
          type: 'button',
          role: 'option',
          'aria-selected': 'false',
          onclick: () => choose(tool)
        },
        tool.id === 'jos-tester'
          ? h('span', { class: 'palette__item-icon palette__item-icon--jd', 'aria-hidden': 'true', text: 'JD' })
          : h('span', { class: 'palette__item-icon' }, icon(tool.icon, 18)),
        h(
          'span',
          { class: 'palette__item-main' },
          h('strong', { text: tool.title }),
          h('small', { text: tool.description || tool.group })
        ),
        h('span', { class: 'palette__tag', text: tool.group })
      );
      listNode.appendChild(item);
    });

    setActive(0);
  }

  function open() {
    clearTimeout(closeTimer);
    overlay.hidden = false;
    input.value = '';
    render('');
    requestAnimationFrame(() => {
      overlay.classList.add('is-open');
      input.focus();
    });
  }

  function close() {
    overlay.classList.remove('is-open');
    closeTimer = setTimeout(() => {
      overlay.hidden = true;
    }, 150);
  }

  input.addEventListener('input', () => render(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(activeIndex - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (matches[activeIndex]) choose(matches[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (overlay.hidden) open();
      else close();
    }
    if (event.key === 'Escape' && !overlay.hidden) close();
  });

  return { open, close };
}
