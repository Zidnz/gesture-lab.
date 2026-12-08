import { h } from './dom';
import { icon } from './icons';

export interface ModalHandle {
  el: HTMLElement;
  body: HTMLElement;
  close(): void;
}

/** Diálogo modal accesible basado en <dialog>. */
export function openModal(title: string, content: Node, opts: { onClose?: () => void; wide?: boolean } = {}): ModalHandle {
  const body = h('div', { class: 'modal-body' }, content);
  const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cerrar', html: icon('close') });
  const dialog = h('dialog', { class: `modal${opts.wide ? ' modal-wide' : ''}`, 'aria-labelledby': 'modal-title' }, h('header', { class: 'modal-head' }, h('h2', { id: 'modal-title' }, title), closeBtn), body);
  document.body.append(dialog);
  const close = () => {
    if (dialog.open) dialog.close();
  };
  dialog.addEventListener('close', () => {
    dialog.remove();
    opts.onClose?.();
  });
  closeBtn.addEventListener('click', close);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  dialog.showModal();
  return { el: dialog, body, close };
}
