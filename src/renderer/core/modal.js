import { h } from './dom.js';
import { icon } from './icons.js';

/**
 * 通用确认框。返回 Promise<boolean>，Esc / 点遮罩 / 取消 = false。
 */
export function confirmDialog({
  title = '确认操作',
  description = '',
  confirmText = '确认',
  cancelText = '取消',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    const overlay = h('div', { class: 'modal-overlay' });
    let finished = false;

    const finish = (value) => {
      if (finished) return;
      finished = true;
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 180);
      resolve(value);
    };

    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
      }
    };

    const cancelButton = h('button', {
      class: 'btn btn--ghost',
      type: 'button',
      onclick: () => finish(false),
      text: cancelText
    });
    const confirmButton = h('button', {
      class: `btn ${danger ? 'btn--danger' : 'btn--primary'}`,
      type: 'button',
      onclick: () => finish(true),
      text: confirmText
    });

    const card = h(
      'div',
      { class: 'modal-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h(
        'div',
        { class: 'modal-card__head' },
        h('h2', { text: title }),
        h('button', {
          class: 'icon-btn',
          type: 'button',
          'aria-label': '关闭',
          onclick: () => finish(false)
        }, icon('close', 16))
      ),
      description ? h('p', { class: 'modal-card__desc', text: description }) : null,
      h('div', { class: 'modal-card__actions' }, cancelButton, confirmButton)
    );

    overlay.appendChild(card);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) finish(false);
    });

    requestAnimationFrame(() => overlay.classList.add('is-open'));
    setTimeout(() => confirmButton.focus(), 60);
  });
}

/** Centered acknowledgement dialog for validation and other blocking warnings. */
export function alertDialog({ title = '请检查输入', description = '', confirmText = '知道了' } = {}) {
  return new Promise((resolve) => {
    const overlay = h('div', { class: 'modal-overlay' });
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 180);
      resolve();
    };

    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish();
      }
    };

    const acknowledgeButton = h('button', {
      class: 'btn btn--primary',
      type: 'button',
      onclick: finish,
      text: confirmText
    });
    const card = h(
      'div',
      { class: 'modal-card modal-card--warning', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-card__head' },
        h('span', { class: 'modal-card__warning-icon' }, icon('alert', 18)),
        h('h2', { text: title }),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: finish }, icon('close', 16))
      ),
      description ? h('p', { class: 'modal-card__desc', text: description }) : null,
      h('div', { class: 'modal-card__actions' }, acknowledgeButton)
    );

    overlay.appendChild(card);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) finish();
    });
    requestAnimationFrame(() => overlay.classList.add('is-open'));
    setTimeout(() => acknowledgeButton.focus(), 60);
  });
}
