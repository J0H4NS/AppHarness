import { STATUS, PAYMENT_STATUS, esc, pct, errorMessage } from './utils.js';

const ICON_PATHS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  tasks: '<path d="M9 5h10M9 12h10M9 19h10"/><path d="m3.5 5 1 1 2-2M3.5 12l1 1 2-2M3.5 19l1 1 2-2"/>',
  gantt: '<path d="M4 5h9M4 12h15M4 19h7"/><path d="M4 3v18"/><rect x="16" y="2.5" width="5" height="5" rx="1"/><rect x="8" y="16.5" width="5" height="5" rx="1"/>',
  materials: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.3 7.6 7.7 4.3 7.7-4.3M12 12v9"/>',
  labor: '<path d="M4 15a8 8 0 0 1 16 0v2H4v-2Z"/><path d="M2.5 19h19M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/>',
  expenses: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2V3Z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  budget: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 15h2"/><path d="M6 6V4h10v2"/>',
  catalog: '<path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4Z"/><path d="M5 17a2 2 0 0 1 2-2h11M9 8h5"/>',
  suppliers: '<path d="M3 20h18M5 20V9l7-5 7 5v11"/><path d="M9 20v-6h6v6M9 9h.01M12 9h.01M15 9h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m13.5 5.5 3 3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  arrowLeft: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  download: '<path d="M12 3v12m0 0 4-4m-4 4-4-4M4 20h16"/>',
  upload: '<path d="M12 16V4m0 0L8 8m4-4 4 4M4 20h16"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  logout: '<path d="M10 4H5v16h5M14 8l4 4-4 4M8 12h11"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.7-4M4 4v5h5M4 13a8 8 0 0 0 14.7 4M20 20v-5h-5"/>',
  alert: '<path d="M12 3 2.8 19h18.4L12 3Z"/><path d="M12 9v4M12 16.5h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  check: '<path d="m5 12 4.5 4.5L19 6.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  file: '<path d="M6 3h8l5 5v13H6V3Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  paperclip: '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L14 3a3.5 3.5 0 0 1 5 5l-9.5 9.5a2 2 0 0 1-3-3L15 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  wallet: '<path d="M4 6h15a2 2 0 0 1 2 2v10H6a2 2 0 0 1-2-2V6Z"/><path d="M4 8V5a2 2 0 0 1 2-2h11v3M16 13h5"/>',
  chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-5M12 16V7M16 16v-8"/>',
  trend: '<path d="m3 17 6-6 4 4 7-8"/><path d="M15 7h5v5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  send: '<path d="m22 2-7 20-4-9-9-4L22 2Z"/><path d="M22 2 11 13"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  home: '<path d="m3 11 9-8 9 8M5 10v10h14V10"/><path d="M9 20v-6h6v6"/>',
};

export function icon(name, className = '') {
  const paths = ICON_PATHS[name] || ICON_PATHS.info;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export function hydrateNavIcons() {
  document.querySelectorAll('.nav-link .nav-icon').forEach((el) => {
    const name = el.parentElement.dataset.nav;
    el.innerHTML = icon(name === 'catalogo-materiales' ? 'catalog' : name === 'proveedores' ? 'suppliers' : name === 'mano-obra' ? 'labor' : name);
  });
}

export function statusBadge(status) {
  const meta = STATUS[status] || { label: status || '—', tone: 'neutral' };
  return `<span class="badge ${meta.tone}">${esc(meta.label)}</span>`;
}

export function paymentBadge(status) {
  const meta = PAYMENT_STATUS[status] || { label: status || '—', tone: 'neutral' };
  return `<span class="badge ${meta.tone}">${esc(meta.label)}</span>`;
}

export function progressCell(percent) {
  const value = Math.max(0, Math.min(100, Number(percent || 0)));
  return `<div class="progress-cell"><div class="progress-line"><div class="mini-bar"><span style="width: ${value}%;"></span></div><span>${pct(value)}</span></div></div>`;
}

export function emptyState({ iconName = 'info', title, text, action = '' }) {
  return `<div class="empty-state"><div class="empty-icon">${icon(iconName)}</div><h3>${esc(title)}</h3><p>${text}</p>${action}</div>`;
}

export function infoBanner(text, tone = 'info') {
  return `<div class="info-banner ${tone === 'warning' ? 'warning-banner' : ''}">${icon(tone === 'warning' ? 'alert' : 'info')}<div>${text}</div></div>`;
}

export function loadingPage(text = 'Cargando información...') {
  return `<div class="loading-page"><span class="spinner"></span><span>${esc(text)}</span></div>`;
}

export function errorPanel(message, onRetry = true) {
  return `<div class="card">${emptyState({
    iconName: 'alert',
    title: 'No se pudo cargar la vista',
    text: esc(message),
    action: onRetry ? '<button class="btn btn-primary" type="button" data-retry>Reintentar</button>' : '',
  })}</div>`;
}

let activeModal = null;

function cleanupModal() {
  if (!activeModal) return;
  document.removeEventListener('keydown', activeModal.onKeyDown);
  activeModal = null;
  document.body.classList.remove('modal-open');
}

export function closeModal() {
  const state = activeModal;
  cleanupModal();
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  state?.onClose?.();
  if (state?.lastFocus && document.contains(state.lastFocus)) state.lastFocus.focus();
}

export function openModal({ title, subtitle = '', body = '', size = '', onMount, onClose, closeOnBackdrop = true }) {
  if (activeModal) cleanupModal();
  const lastFocus = document.activeElement;
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-panel ${size ? `modal-${size}` : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-head">
          <div>
            <h3 id="modal-title">${esc(title)}</h3>
            ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
          </div>
          <button class="icon-btn modal-close" type="button" data-modal-close aria-label="Cerrar">${icon('x')}</button>
        </div>
        <div class="modal-body">${body}</div>
      </div>
    </div>`;
  document.body.classList.add('modal-open');

  const overlay = root.querySelector('[data-modal-backdrop]');
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
    }
  };
  document.addEventListener('keydown', onKeyDown);
  activeModal = { lastFocus, onClose, onKeyDown };

  root.querySelectorAll('[data-modal-close]').forEach((button) => {
    button.addEventListener('click', closeModal);
  });
  if (closeOnBackdrop) {
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) closeModal();
    });
  }

  const panel = root.querySelector('.modal-panel');
  onMount?.(panel, closeModal);
  const focusable = panel.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([data-modal-close])');
  focusable?.focus();
  return { panel, close: closeModal };
}

export function formModal({
  title,
  subtitle = '',
  body = '',
  submitLabel = 'Guardar',
  cancelLabel = 'Cancelar',
  size = 'md',
  onSubmit,
  onMount,
  danger = false,
  submitId = '',
}) {
  const formHtml = `
    <form id="modal-form" novalidate>
      ${body}
      <div class="form-error hidden" data-form-error role="alert"></div>
      <div class="modal-actions">
        <button class="btn btn-secondary" type="button" data-modal-close>${esc(cancelLabel)}</button>
        <button class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" type="submit" ${submitId ? `id="${esc(submitId)}"` : ''}>${esc(submitLabel)}</button>
      </div>
    </form>`;
  return openModal({
    title,
    subtitle,
    body: formHtml,
    size,
    onMount: (panel, close) => {
      const form = panel.querySelector('#modal-form');
      const errorBox = panel.querySelector('[data-form-error]');
      const submitButton = form.querySelector('button[type="submit"]');
      onMount?.({ form, panel, close, errorBox });

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submitButton.disabled) return;
        errorBox.classList.add('hidden');
        errorBox.textContent = '';
        submitButton.disabled = true;
        const originalText = submitButton.textContent;
        submitButton.textContent = 'Guardando...';
        try {
          await onSubmit(new FormData(form), form, { close });
          close();
        } catch (error) {
          errorBox.textContent = errorMessage(error);
          errorBox.classList.remove('hidden');
          errorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } finally {
          if (document.body.contains(submitButton)) {
            submitButton.disabled = false;
            submitButton.textContent = originalText;
          }
        }
      });
    },
  });
}

export function confirmDialog({ title, message, confirmLabel = 'Eliminar', cancelLabel = 'Cancelar', danger = true, size = 'sm' }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    openModal({
      title,
      size,
      body: `
        <div class="confirm-message">${message}</div>
        <div class="modal-actions">
          <button class="btn btn-secondary" type="button" data-modal-close>${esc(cancelLabel)}</button>
          <button class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" type="button" data-confirm-ok>${esc(confirmLabel)}</button>
        </div>`,
      onClose: () => finish(false),
      onMount: (panel, close) => {
        panel.querySelector('[data-confirm-ok]').addEventListener('click', () => {
          finish(true);
          close();
        });
      },
    });
  });
}

export function toast(message, type = 'success') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.innerHTML = `${icon(type === 'error' || type === 'warning' ? 'alert' : 'check')}<span>${esc(message)}</span>`;
  root.appendChild(node);
  setTimeout(() => node.remove(), type === 'error' ? 6500 : 4200);
}

export function toastError(error) {
  toast(errorMessage(error), 'error');
}

export function debounceValue(callback, wait = 250) {
  let timeout;
  return (...args) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => callback(...args), wait);
  };
}

export function parseLocalDate(date) {
  if (!date) return null;
  const [year, month, day] = String(date).slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function monthLabel(monthKey) {
  if (!monthKey) return '—';
  const [year, month] = monthKey.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { month: 'short', year: 'numeric' }).format(new Date(year, month - 1, 1));
}

export function monthShort(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { month: 'short' }).format(new Date(year, month - 1, 1)).replace('.', '');
}
