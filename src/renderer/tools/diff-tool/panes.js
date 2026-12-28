/**
 * 左右两栏差异视图：固定行高虚拟列表 + 纵向同步滚动。
 * 行元素由调用方提供，这里只负责渲染窗口、滚动与同步。
 */

import { h } from '../../core/dom.js';

/** 差异视图固定行高（像素），与 diff.css 中的 .diff-row 保持一致。 */
export const ROW_HEIGHT = 22;

const OVERSCAN = 10;

function createVirtualList(container, renderItem, onScroll) {
  const spacer = h('div', { class: 'diff-vlist__spacer' });
  const content = h('div', { class: 'diff-vlist__content' });
  container.append(spacer, content);
  let count = 0;

  function render() {
    const viewport = container.clientHeight;
    const first = Math.max(0, Math.floor(container.scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(count, first + Math.ceil(viewport / ROW_HEIGHT) + OVERSCAN * 2);
    const fragment = document.createDocumentFragment();
    for (let index = first; index < last; index += 1) fragment.appendChild(renderItem(index));
    content.replaceChildren(fragment);
    content.style.transform = 'translateY(' + first * ROW_HEIGHT + 'px)';
    spacer.style.height = count * ROW_HEIGHT + 'px';
  }

  function handleScroll() {
    render();
    if (onScroll) onScroll(container);
  }

  container.addEventListener('scroll', handleScroll, { passive: true });

  return {
    setCount(next) {
      count = next;
      render();
    },
    refresh: render,
    scrollToItem(index) {
      const offset = Math.floor(container.clientHeight * 0.3);
      container.scrollTop = Math.max(0, index * ROW_HEIGHT - offset);
      render();
    },
    destroy() {
      container.removeEventListener('scroll', handleScroll);
      spacer.remove();
      content.remove();
    }
  };
}

/**
 * @param {{ leftBody: HTMLElement, rightBody: HTMLElement, gutterBody: HTMLElement,
 *           renderRow: (item, side) => HTMLElement,
 *           renderFold: (item, side) => HTMLElement,
 *           renderGutter: (item, index) => HTMLElement }} config
 */
export function createDiffPanes({ leftBody, rightBody, gutterBody, renderRow, renderFold, renderGutter }) {
  let syncScroll = true;
  let items = [];

  const renderItem = (side) => (index) => {
    const item = items[index];
    if (!item) return h('div', { class: 'diff-row' });
    if (side === 'gutter') return renderGutter(item, index);
    return item.kind === 'fold' ? renderFold(item, side) : renderRow(item, side);
  };

  function mirror(source, targetBody, targetList) {
    if (!syncScroll) return;
    if (Math.abs(targetBody.scrollTop - source.scrollTop) < 1) return;
    targetBody.scrollTop = source.scrollTop;
    targetList.refresh();
  }

  const left = createVirtualList(leftBody, renderItem('left'), (source) => {
    mirror(source, rightBody, right);
    followGutter(source);
  });
  const right = createVirtualList(rightBody, renderItem('right'), (source) => mirror(source, leftBody, left));
  const gutter = createVirtualList(gutterBody, renderItem('gutter'), null);

  function followGutter(source) {
    if (Math.abs(gutterBody.scrollTop - source.scrollTop) < 1) return;
    gutterBody.scrollTop = source.scrollTop;
    gutter.refresh();
  }

  return {
    setItems(next) {
      items = next;
      left.setCount(items.length);
      right.setCount(items.length);
      gutter.setCount(items.length);
    },
    refresh() {
      left.refresh();
      right.refresh();
      gutter.refresh();
    },
    scrollToItem(index) {
      left.scrollToItem(index);
      right.scrollToItem(index);
      gutter.scrollToItem(index);
    },
    setSyncScroll(value) {
      syncScroll = Boolean(value);
      if (syncScroll) {
        rightBody.scrollTop = leftBody.scrollTop;
        right.refresh();
      }
    },
    destroy() {
      left.destroy();
      right.destroy();
      gutter.destroy();
    }
  };
}
