export const PAYMENT_METHODS = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'otro', label: 'Otro' },
];

export const MANUAL_TYPES = [
  { value: 'transporte', label: 'Transporte' },
  { value: 'herramienta', label: 'Herramienta' },
  { value: 'imprevisto', label: 'Imprevisto' },
  { value: 'otro', label: 'Otro' },
];

export const ALL_EXPENSE_TYPES = [
  { value: 'material', label: 'Material' },
  { value: 'mano_obra', label: 'Mano de obra' },
  ...MANUAL_TYPES,
];

export const STATUS = {
  pendiente: { label: 'Pendiente', tone: 'neutral' },
  en_proceso: { label: 'En proceso', tone: 'info' },
  completada: { label: 'Completada', tone: 'ok' },
  suspendida: { label: 'Suspendida', tone: 'warning' },
};

export const PAYMENT_STATUS = {
  pendiente: { label: 'Pendiente', tone: 'neutral' },
  parcial: { label: 'Pago parcial', tone: 'warning' },
  pagado: { label: 'Pagado', tone: 'ok' },
};

export const PAYMENT_LABEL = Object.fromEntries(PAYMENT_METHODS.map((item) => [item.value, item.label]));
export const TYPE_LABEL = Object.fromEntries(ALL_EXPENSE_TYPES.map((item) => [item.value, item.label]));

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat('es-CO', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});

export function num(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function money(value, { sign = false } = {}) {
  const parsed = num(value);
  const text = copFormatter.format(Math.abs(parsed)).replace(/\u00a0/g, ' ');
  if (!sign) return parsed < 0 ? `-${text}` : text;
  if (parsed > 0) return `+${text}`;
  if (parsed < 0) return `−${text}`;
  return text;
}

export function compactMoney(value) {
  const parsed = num(value);
  const abs = Math.abs(parsed);
  if (abs >= 1_000_000_000) return `$ ${(parsed / 1_000_000_000).toFixed(1)} mil M`;
  if (abs >= 1_000_000) return `$ ${(parsed / 1_000_000).toFixed(1)} M`;
  if (abs >= 1_000) return `$ ${(parsed / 1_000).toFixed(0)} mil`;
  return money(parsed);
}

export function qty(value) {
  return numberFormatter.format(num(value));
}

export function int(value) {
  return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(num(value));
}

export function pct(value, decimals = 0) {
  return `${num(value).toLocaleString('es-CO', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function formatDate(value) {
  if (!value) return '—';
  const text = String(value).slice(0, 10);
  const [year, month, day] = text.split('-');
  if (!year || !month || !day) return '—';
  return `${day}/${month}/${year}`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  let text = String(value);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(text)) text = `${text.replace(' ', 'T')}Z`;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return formatDate(value);
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function isoToday() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function calendarDays(start, end) {
  if (!start || !end) return null;
  const a = new Date(`${String(start).slice(0, 10)}T00:00:00`);
  const b = new Date(`${String(end).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b - a) / 86_400_000) + 1;
}

export function daysUntil(date) {
  if (!date) return null;
  const today = new Date(`${isoToday()}T00:00:00`);
  const target = new Date(`${String(date).slice(0, 10)}T00:00:00`);
  return Math.round((target - today) / 86_400_000);
}

export function dateLabel(value) {
  return formatDate(value);
}

export function initials(name) {
  return String(name || 'A')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export function slugClass(value) {
  return String(value || '').replace(/[^a-z0-9_-]/gi, '');
}

export function optionList(items, selected, { placeholder = '' } = {}) {
  const first = placeholder !== '' ? `<option value="">${esc(placeholder)}</option>` : '';
  return (
    first +
    items
      .map((item) => {
        const value = item.value ?? item;
        const label = item.label ?? item;
        return `<option value="${esc(value)}" ${String(value) === String(selected ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
      })
      .join('')
  );
}

export function debounce(callback, wait = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => callback(...args), wait);
  };
}

export function errorMessage(error) {
  if (Array.isArray(error?.details) && error.details.length) {
    return error.details.map((item) => item.message).join(' ');
  }
  return error?.message || 'No se pudo completar la operación.';
}
