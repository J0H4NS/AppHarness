import { api } from '../api.js';
import { emptyState, icon, toastError } from '../ui.js';
import { esc, money, num, qty } from '../utils.js';

function delta(value) {
  const amount = num(value);
  return `<span class="${amount > 0 ? 'text-danger' : amount < 0 ? 'text-ok' : 'muted'}">${money(amount, { sign: true })}</span>`;
}

export default async function render(root, ctx) {
  let rows;
  try {
    rows = await api.get(`/proyectos/${ctx.projectId}/materiales/resumen`);
  } catch (error) {
    toastError(error);
    throw error;
  }

  const totals = rows.reduce(
    (acc, row) => {
      acc.presupuesto += num(row.valor_presupuestado);
      acc.real += num(row.valor_real);
      acc.pagado += num(row.pagado);
      return acc;
    },
    { presupuesto: 0, real: 0, pagado: 0 },
  );

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Materiales</h2>
        <p>Presupuesto y costo real de todos los materiales por actividad. Entra en una línea para registrar compras, pagos parciales y soportes.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn-secondary" href="#/catalogo-materiales">${icon('catalog')} Catálogo de materiales</a>
        <a class="btn btn-primary" href="#/obra">${icon('tasks')} Ir a actividades</a>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Presupuestado en materiales</span><span class="kpi-icon">${icon('budget')}</span></div><div class="kpi-value">${money(totals.presupuesto)}</div><div class="kpi-foot">${rows.length} línea(s) de material en actividades</div></div>
      <div class="kpi-card info"><div class="kpi-top"><span class="kpi-label">Costo real en compras</span><span class="kpi-icon">${icon('materials')}</span></div><div class="kpi-value">${money(totals.real)}</div><div class="kpi-foot">${totals.real > totals.presupuesto && totals.presupuesto > 0 ? 'Por encima del presupuesto' : 'Compras reales no anuladas'}</div></div>
      <div class="kpi-card ok"><div class="kpi-top"><span class="kpi-label">Pagado a proveedores</span><span class="kpi-icon">${icon('wallet')}</span></div><div class="kpi-value">${money(totals.pagado)}</div><div class="kpi-foot">Pagos registrados desde compras</div></div>
      <div class="kpi-card warning"><div class="kpi-top"><span class="kpi-label">Por pagar</span><span class="kpi-icon">${icon('clock')}</span></div><div class="kpi-value">${money(Math.max(0, totals.real - totals.pagado))}</div><div class="kpi-foot">Saldo de compras comprometidas</div></div>
    </div>

    <div class="filter-bar">
      <label class="field search"><span>Buscar</span><div class="search-wrap">${icon('search')}<input type="text" data-q placeholder="Material, actividad, código o etapa..." autocomplete="off" /></div></label>
    </div>

    <div class="card card-flush">
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Material</th><th>Actividad</th><th class="num">Presupuestado</th><th class="num">Compra real</th><th class="num">Diferencia</th><th class="num">Pagado / por pagar</th><th class="actions">Acciones</th></tr></thead>
          <tbody data-rows></tbody>
        </table>
      </div>
      <div class="table-footer"><span data-count></span><span>Los valores están en COP.</span></div>
    </div>
  `;

  const tbody = root.querySelector('[data-rows]');
  const countEl = root.querySelector('[data-count]');
  const search = root.querySelector('[data-q]');

  function paint() {
    const term = search.value.trim().toLowerCase();
    const filtered = rows.filter((row) =>
      term
        ? `${row.material_nombre} ${row.actividad_nombre} ${row.actividad_codigo} ${row.etapa_nombre}`.toLowerCase().includes(term)
        : true,
    );
    countEl.textContent = `Mostrando ${filtered.length} de ${rows.length} líneas de material.`;
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="7">${emptyState({
        iconName: 'materials',
        title: rows.length ? 'No hay líneas que coincidan con la búsqueda' : 'Aún no hay materiales presupuestados',
        text: rows.length
          ? 'Prueba con otro término de búsqueda.'
          : 'Abre una actividad y agrega sus materiales para empezar a controlar compras y pagos.',
        action: rows.length ? '' : '<a class="btn btn-primary" href="#/obra">Ir a actividades</a>',
      })}</td></tr>`;
      return;
    }
    tbody.innerHTML = filtered
      .map(
        (row) => `<tr>
          <td><div class="supplier-line"><span class="supplier-avatar material-avatar">${icon('materials')}</span><div><div class="cell-title">${esc(row.material_nombre)}</div><div class="cell-sub">${qty(row.cantidad_presupuestada)} ${esc(row.unidad_medida)} × ${money(row.precio_unitario_presupuestado)}</div></div></div></td>
          <td><a href="#/actividad/${row.actividad_id}/materiales" class="link-btn">${esc(row.actividad_codigo)} · ${esc(row.actividad_nombre)}</a><div class="cell-sub">${esc(row.etapa_codigo)} · ${esc(row.etapa_nombre)}</div></td>
          <td class="num"><strong>${money(row.valor_presupuestado)}</strong></td>
          <td class="num"><strong>${money(row.valor_real)}</strong><div class="cell-sub">${qty(row.cantidad_comprada)} ${esc(row.unidad_medida)} · ${row.total_compras} compra(s)</div></td>
          <td class="num">${delta(row.diferencia)}</td>
          <td class="num"><strong>${money(row.pagado)}</strong><div class="cell-sub">Por pagar ${money(row.por_pagar)}</div></td>
          <td class="actions"><a class="btn btn-soft btn-sm" href="#/material/${row.id}">${icon('materials')} Gestionar</a></td>
        </tr>`,
      )
      .join('');
  }
  search.addEventListener('input', paint);
  paint();
}
