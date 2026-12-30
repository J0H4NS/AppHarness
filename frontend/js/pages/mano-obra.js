import { api } from '../api.js';
import { emptyState, icon, paymentBadge, toastError } from '../ui.js';
import { esc, money, num, pct } from '../utils.js';

export default async function render(root, ctx) {
  let rows;
  try {
    rows = await api.get(`/proyectos/${ctx.projectId}/mano-obra/resumen`);
  } catch (error) {
    toastError(error);
    throw error;
  }
  const totals = rows.reduce(
    (acc, row) => {
      acc.presupuesto += num(row.valor_presupuestado);
      acc.comprometido += num(row.valor_comprometido);
      acc.pagado += num(row.pagado);
      return acc;
    },
    { presupuesto: 0, comprometido: 0, pagado: 0 },
  );

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Mano de obra</h2>
        <p>Presupuesto, contratos y pagos de todos los trabajos por actividad. Los pagos parciales se consultan y se registran desde cada actividad.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn-primary" href="#/obra">${icon('tasks')} Ir a actividades</a>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Presupuestado</span><span class="kpi-icon">${icon('budget')}</span></div><div class="kpi-value">${money(totals.presupuesto)}</div><div class="kpi-foot">${rows.length} registro(s) de mano de obra</div></div>
      <div class="kpi-card info"><div class="kpi-top"><span class="kpi-label">Comprometido</span><span class="kpi-icon">${icon('labor')}</span></div><div class="kpi-value">${money(totals.comprometido)}</div><div class="kpi-foot">${totals.comprometido > totals.presupuesto ? 'Por encima del presupuesto' : 'Dentro del presupuesto'}</div></div>
      <div class="kpi-card ok"><div class="kpi-top"><span class="kpi-label">Pagado</span><span class="kpi-icon">${icon('wallet')}</span></div><div class="kpi-value">${money(totals.pagado)}</div><div class="kpi-foot">${totals.comprometido > 0 ? `${pct((totals.pagado / totals.comprometido) * 100, 0)} del compromiso` : 'Sin pagos registrados'}</div></div>
      <div class="kpi-card warning"><div class="kpi-top"><span class="kpi-label">Saldo pendiente</span><span class="kpi-icon">${icon('clock')}</span></div><div class="kpi-value">${money(Math.max(0, totals.comprometido - totals.pagado))}</div><div class="kpi-foot">Por pagar a contratistas</div></div>
    </div>

    <div class="filter-bar">
      <label class="field search"><span>Buscar</span><div class="search-wrap">${icon('search')}<input type="text" data-q placeholder="Trabajo, responsable, actividad..." autocomplete="off" /></div></label>
      <label class="field"><span>Estado del pago</span><select data-status><option value="">Todos</option><option value="pendiente">Pendiente</option><option value="parcial">Pago parcial</option><option value="pagado">Pagado</option></select></label>
    </div>

    <div class="card card-flush">
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Trabajo y responsable</th><th>Actividad</th><th class="num">Presupuestado</th><th class="num">Comprometido</th><th class="num">Pagado</th><th class="num">Saldo pendiente</th><th>Estado pago</th><th class="actions">Acciones</th></tr></thead>
          <tbody data-rows></tbody>
        </table>
      </div>
      <div class="table-footer"><span data-count></span><span>Los pagos vigentes no incluyen gastos anulados.</span></div>
    </div>
  `;

  const tbody = root.querySelector('[data-rows]');
  const countEl = root.querySelector('[data-count]');
  const search = root.querySelector('[data-q]');
  const status = root.querySelector('[data-status]');

  function paint() {
    const term = search.value.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (status.value && row.estado_pago !== status.value) return false;
      if (term && !`${row.descripcion} ${row.responsable} ${row.actividad_nombre} ${row.actividad_codigo}`.toLowerCase().includes(term)) return false;
      return true;
    });
    countEl.textContent = `Mostrando ${list.length} de ${rows.length} registros.`;
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="8">${emptyState({
        iconName: 'labor',
        title: rows.length ? 'No hay registros con estos filtros' : 'Aún no hay mano de obra registrada',
        text: rows.length ? 'Ajusta la búsqueda o el estado del pago.' : 'Abre una actividad y agrega los trabajos con su responsable, presupuesto y valor comprometido.',
        action: rows.length ? '' : '<a class="btn btn-primary" href="#/obra">Ir a actividades</a>',
      })}</td></tr>`;
      return;
    }
    tbody.innerHTML = list
      .map(
        (row) => `<tr>
          <td><div class="cell-title">${esc(row.descripcion)}</div><div class="cell-sub">${esc(row.responsable)} · ${(row.pagos || []).length} pago(s) en historial</div></td>
          <td><a class="link-btn" href="#/actividad/${row.actividad_id}/mano-obra">${esc(row.actividad_codigo)} · ${esc(row.actividad_nombre)}</a><div class="cell-sub">${esc(row.etapa_codigo)} · ${esc(row.etapa_nombre)}</div></td>
          <td class="num">${money(row.valor_presupuestado)}</td>
          <td class="num"><strong>${money(row.valor_comprometido)}</strong></td>
          <td class="num">${money(row.pagado)}</td>
          <td class="num ${num(row.saldo_pendiente) > 0 ? 'text-warning' : ''}"><strong>${money(row.saldo_pendiente)}</strong></td>
          <td>${paymentBadge(row.estado_pago)}</td>
          <td class="actions"><a class="btn btn-soft btn-sm" href="#/actividad/${row.actividad_id}/mano-obra">${icon('wallet')} ${num(row.saldo_pendiente) > 0 ? 'Pagar' : 'Ver pagos'}</a></td>
        </tr>`,
      )
      .join('');
  }
  search.addEventListener('input', paint);
  status.addEventListener('change', paint);
  paint();
}
