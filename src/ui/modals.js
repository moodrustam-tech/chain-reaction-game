// Окна как стек (скилл game-ui-ux): новое окно кладётся сверху, «назад» снимает верхнее.
// Ввод получает только верхнее окно, фокус заперт внутри него и возвращается туда,
// где был до открытия.
// Кольцо фокуса нужно тем, кто играет с клавиатуры; на телефоне фокус ставим на само окно,
// чтобы на кнопке не висела синяя рамка.
let keyboardUser = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => { if (e.key === 'Tab' || e.key.startsWith('Arrow')) keyboardUser = true; }, true);
  window.addEventListener('pointerdown', () => { keyboardUser = false; }, true);
}

export function createModals(root) {
  const stack = [];

  function focusables(el) {
    return [...el.querySelectorAll('button:not([disabled]), input, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.closest('[hidden]'));
  }

  function onKey(e) {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (top.opts.dismissible !== false) close();
      return;
    }
    if (e.key === 'Tab') {
      const f = focusables(top.card);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  window.addEventListener('keydown', onKey, true);

  /**
   * open(html, { cls, onAction(act, btn), onClose, dismissible, label })
   * Кнопки с data-act вызывают onAction; data-act="close" закрывает окно.
   */
  function open(html, opts = {}) {
    const prevFocus = document.activeElement;
    for (const m of stack) m.el.classList.add('under');
    const el = document.createElement('div');
    el.className = 'modal';
    el.innerHTML = `<div class="card ${opts.cls || ''}" tabindex="-1" role="dialog" aria-modal="true" ${opts.label ? `aria-label="${opts.label}"` : ''}>${html}</div>`;
    const card = el.firstElementChild;
    const entry = { el, card, opts, prevFocus };
    el.addEventListener('click', (e) => {
      if (stack[stack.length - 1] !== entry) return;
      const btn = e.target.closest('button');
      if (!btn) {
        if (e.target === el && opts.dismissible !== false) close();
        return;
      }
      const act = btn.dataset.act;
      if (act === 'close') { close(); return; }
      if (opts.onAction) opts.onAction(act, btn, entry);
    });
    root.appendChild(el);
    stack.push(entry);
    const first = card.querySelector('[data-autofocus]') || card.querySelector('.btn-go') || focusables(card)[0];
    if (first && keyboardUser) first.focus({ preventScroll: true });
    else card.focus({ preventScroll: true });
    return entry;
  }

  function close(entry = stack[stack.length - 1]) {
    const i = stack.indexOf(entry);
    if (i < 0) return;
    stack.splice(i, 1);
    entry.el.remove();
    const top = stack[stack.length - 1];
    if (top) top.el.classList.remove('under');
    if (entry.prevFocus && entry.prevFocus.isConnected && typeof entry.prevFocus.focus === 'function') entry.prevFocus.focus({ preventScroll: true });
    if (entry.opts.onClose) entry.opts.onClose();
  }

  function closeAll() { while (stack.length) close(); }

  return {
    open, close, closeAll,
    get count() { return stack.length; },
    get top() { return stack[stack.length - 1] || null; },
    has(cls) { return stack.some((m) => m.card.classList.contains(cls)); },
  };
}
