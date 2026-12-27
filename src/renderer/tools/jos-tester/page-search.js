import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';

export function createPageSearchBar() {
  const input = h('input', {
    class: 'request-details__search-input',
    type: 'search',
    placeholder: '搜索当前界面…',
    autocomplete: 'off',
    'aria-label': '搜索当前界面',
    'data-testid': 'jos-page-search-input'
  });
  const count = h('span', {
    class: 'request-details__search-count',
    'aria-live': 'polite',
    'data-testid': 'jos-page-search-count',
    text: '输入搜索词'
  });
  const previous = h('button', {
    class: 'request-details__search-button',
    type: 'button',
    title: '上一个匹配项（Shift+Enter）',
    'aria-label': '上一个匹配项',
    disabled: true,
    onclick: () => bar.__navigate(-1)
  }, '上一个');
  const next = h('button', {
    class: 'request-details__search-button',
    type: 'button',
    title: '下一个匹配项（Enter）',
    'aria-label': '下一个匹配项',
    disabled: true,
    onclick: () => bar.__navigate(1)
  }, '下一个');
  const close = h('button', {
    class: 'icon-btn',
    type: 'button',
    title: '关闭搜索（Esc）',
    'aria-label': '关闭搜索',
    'data-testid': 'jos-page-search-close',
    onclick: () => bar.__close()
  }, icon('close', 14));
  const bar = h('div', {
    class: 'request-details__search jos-page-search',
    hidden: true,
    'data-testid': 'jos-page-search'
  },
    h('label', { class: 'request-details__search-field' }, icon('search', 15), input),
    count,
    previous,
    next,
    close
  );
  bar.__input = input;
  return bar;
}

export function createPageSearchController(root, bar) {
  const input = bar.querySelector('input');
  const count = bar.querySelector('[data-testid="jos-page-search-count"]');
  const previousButton = bar.querySelector('[aria-label="上一个匹配项"]');
  const nextButton = bar.querySelector('[aria-label="下一个匹配项"]');
  let open = false;
  let term = '';
  let matches = [];
  let activeIndex = -1;
  let observer = null;

  function clearHighlights() {
    for (const mark of root.querySelectorAll('mark.request-details__match')) {
      const parent = mark.parentNode;
      mark.replaceWith(document.createTextNode(mark.textContent || ''));
      parent?.normalize();
    }
    for (const control of root.querySelectorAll('.jos-page-search__control-match')) {
      control.classList.remove('jos-page-search__control-match', 'is-current');
    }
    matches = [];
    activeIndex = -1;
  }

  function syncCount() {
    count.textContent = matches.length
      ? `${activeIndex + 1} / ${matches.length}`
      : term ? '0 / 0' : '输入搜索词';
    previousButton.disabled = matches.length === 0;
    nextButton.disabled = matches.length === 0;
  }

  function navigate(index) {
    if (!matches.length) return;
    activeIndex = (index + matches.length) % matches.length;
    const activeControl = matches[activeIndex].control;
    matches.forEach((match, matchIndex) => {
      if (match.mark) match.mark.classList.toggle('is-current', matchIndex === activeIndex);
      if (match.control) match.control.classList.toggle('is-current', match.control === activeControl);
    });
    const match = matches[activeIndex];
    (match.mark || match.control)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    syncCount();
  }

  function isVisible(element) {
    for (let current = element; current && root.contains(current); current = current.parentElement) {
      if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
      const style = getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return element.getClientRects().length > 0;
  }

  function addTextMatches(node, needle) {
    const source = node.nodeValue || '';
    const lower = source.toLocaleLowerCase();
    let cursor = 0;
    let index = lower.indexOf(needle, cursor);
    if (index < 0) return;

    const fragment = document.createDocumentFragment();
    while (index >= 0) {
      if (index > cursor) fragment.appendChild(document.createTextNode(source.slice(cursor, index)));
      const mark = h('mark', {
        class: 'request-details__match',
        text: source.slice(index, index + term.length)
      });
      fragment.appendChild(mark);
      matches.push({ mark });
      cursor = index + term.length;
      index = lower.indexOf(needle, cursor);
    }
    if (cursor < source.length) fragment.appendChild(document.createTextNode(source.slice(cursor)));
    node.parentNode?.replaceChild(fragment, node);
  }

  function refresh(value = input.value) {
    const previousIndex = activeIndex;
    observer?.disconnect();
    clearHighlights();
    term = String(value ?? '').trim();
    if (!term) {
      syncCount();
      observer?.observe(root, { subtree: true, childList: true, characterData: true });
      return;
    }

    const needle = term.toLocaleLowerCase();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    const targets = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (bar.contains(node)) continue;
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea')) {
          if (!isVisible(node) || node.type === 'password') continue;
          targets.push({ control: node });
        }
      } else if (node.nodeValue?.trim() && isVisible(node.parentElement)) {
        targets.push({ text: node });
      }
    }

    for (const target of targets) {
      if (target.control) {
        const source = String(target.control.value ?? '');
        const lower = source.toLocaleLowerCase();
        let from = 0;
        let found = lower.indexOf(needle, from);
        while (found >= 0) {
          target.control.classList.add('jos-page-search__control-match');
          matches.push({ control: target.control, start: found, end: found + term.length });
          from = found + term.length;
          found = lower.indexOf(needle, from);
        }
      } else {
        addTextMatches(target.text, needle);
      }
    }

    if (matches.length) activeIndex = Math.min(Math.max(previousIndex, 0), matches.length - 1);
    syncCount();
    if (matches.length) navigate(activeIndex);
    observer?.observe(root, { subtree: true, childList: true, characterData: true });
  }

  function openSearch() {
    open = true;
    bar.hidden = false;
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  }

  function closeSearch() {
    if (!open && bar.hidden) return;
    open = false;
    observer?.disconnect();
    bar.hidden = true;
    input.value = '';
    clearHighlights();
    term = '';
    syncCount();
    observer?.observe(root, { subtree: true, childList: true, characterData: true });
  }

  input.addEventListener('input', () => refresh(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      navigate(activeIndex + (event.shiftKey ? -1 : 1));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
    }
  });
  bar.__navigate = (direction) => navigate(activeIndex + direction);
  bar.__close = closeSearch;

  root.addEventListener('input', onControlChange, true);
  root.addEventListener('change', onControlChange, true);
  function onControlChange(event) {
    if (open && event.target !== input && term) refresh(input.value);
  }

  observer = new MutationObserver((records) => {
    const relevant = records.some((record) => {
      const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      return !bar.contains(target);
    });
    if (open && term && relevant) refresh(input.value);
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true });

  function onKeyDown(event) {
    if (!root.isConnected) return;
    if (event.defaultPrevented || !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f')) return;
    if (document.querySelector('[data-testid="jos-request-details"].is-open, .modal-overlay.is-open')) return;
    event.preventDefault();
    openSearch();
  }
  document.addEventListener('keydown', onKeyDown);
  return {
    close: closeSearch,
    destroy() {
      closeSearch();
      observer?.disconnect();
      root.removeEventListener('input', onControlChange, true);
      root.removeEventListener('change', onControlChange, true);
      document.removeEventListener('keydown', onKeyDown);
    }
  };
}
