import { api } from '../api.js';
import { emptyState, icon, infoBanner, toastError } from '../ui.js';
import { esc, money, num } from '../utils.js';

export default async function render(root, ctx) {
  let stages;
  let activities;
  let dashboard;
  try {
    [stages, activities, dashboard] = await Promise.all([
      api.get(`/proyectos/${ctx.projectId}/etapas`),
      api.get(`/proyectos/${ctx.projectId}/actividades`),
      api.get(`/proyectos/${ctx.projectId}/dashboard`),
    ]);
  } catch (error) {
    toastError(error);
    throw error;
  }

  const f = dashboard.finanzas;
  const totalMaterials = stages.reduce((sum, stage) => sum + num(stage.presupuesto_materiales), 0);
  const totalLabor = stages.reduce((sum, stage) => sum + num(stage.presupuesto_mano_obra), 0);
  const totalBudget = stages.reduce((sum, stage) => sum + num(stage.presupuesto_total), 0);
  const byStage = new Map();
  activities.forEach((activity) => {
    const key = Number(activity.etapa_id);
    if (!byStage.has(key)) byStage.set(key, []);
    byStage.get(key).push(activity);
  });

  const stageRows = stages
    .map((stage) => {
      const list = byStage.get(Number(stage.id)) || [];
      const stageMaterial = num(stage.presupuesto_materiales);
      const stageLabor = num(stage.presupuesto_mano_obra);
      const stageTotal = num(stage.presupuesto_total);
      const activityRows = list.length
        ? list
            .map((activity) => {
              const material = num(activity.presupuesto_materiales);
              const labor = num(activity.presupuesto_mano_obra);
              return `<tr class="budget-activity-row">
                <td><div class="budget-activity-cell"><span class="stage-code">${esc(activity.codigo)}</span><a class="link-btn" href="#/actividad/${activity.id}/materiales">${esc(activity.nombre)}</a></div></td>
                <td class="num">${money(material)}</td>
                <td class="num">${money(labor)}</td>
                <td class="num"><strong>${money(material + labor)}</strong></td>
              </tr>`;
            })
            .join('')
        : `<tr class="budget-activity-row"><td colspan="4"><span class="muted small">Esta etapa todavía no tiene actividades.</span></td></tr>`;
      return `<tr class="budget-stage-row">
          <td><div class="budget-stage-cell"><span class="stage-code">${esc(stage.codigo)}</span><div><strong>${esc(stage.nombre)}</strong><div class="cell-sub">Actividad principal · ${list.length} actividad(es)</div></div></div></td>
          <td class="num"><strong>${money(stageMaterial)}</strong></td>
          <td class="num"><strong>${money(stageLabor)}</strong></td>
          <td class="num"><strong>${money(stageTotal)}</strong></td>
        </tr>${activityRows}
        <tr class="budget-subtotal-row">
          <td class="text-right">Total etapa <strong>${esc(stage.codigo)} · ${esc(stage.nombre)}</strong></td>
          <td class="num">${money(stageMaterial)}</td>
          <td class="num">${money(stageLabor)}</td>
          <td class="num"><strong>${money(stageTotal)}</strong></td>
        </tr>`;
    })
    .join('');

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Presupuesto por actividades</h2>
        <p>El presupuesto de cada actividad es la suma de sus materiales y su mano de obra presupuestados. Cada etapa (actividad principal) suma el presupuesto de sus actividades.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn-primary" href="#/obra">${icon('tasks')} Gestionar actividades</a>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card featured"><div class="kpi-top"><span class="kpi-label">Presupuesto total de obra</span><span class="kpi-icon">${icon('wallet')}</span></div><div class="kpi-value">${money(totalBudget)}</div><div class="kpi-foot">Suma de las ${stages.length} etapas</div></div>
      <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Materiales presupuestados</span><span class="kpi-icon">${icon('materials')}</span></div><div class="kpi-value">${money(totalMaterials)}</div><div class="kpi-foot">Presupuestados dentro de las actividades</div></div>
      <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Mano de obra presupuestada</span><span class="kpi-icon">${icon('labor')}</span></div><div class="kpi-value">${money(totalLabor)}</div><div class="kpi-foot">Presupuestada dentro de las actividades</div></div>
      <div class="kpi-card ${num(f.saldoDisponible) < 0 ? 'danger' : 'ok'}"><div class="kpi-top"><span class="kpi-label">Costo real ejecutado</span><span class="kpi-icon">${icon('trend')}</span></div><div class="kpi-value">${money(f.totalEjecutado)}</div><div class="kpi-foot">Compras, compromisos de mano de obra y otros gastos pagados</div></div>
    </div>

    ${infoBanner(
      'El presupuesto se edita dentro de cada actividad: agrega o ajusta sus materiales presupuestados y su mano de obra presupuestada. Los gastos generales (transporte, herramientas, imprevistos) se registran como costo real, pero no forman parte del presupuesto de obra.',
    )}

    <div class="finance-strip">
      <div class="finance-box"><span>Presupuesto total</span><strong>${money(totalBudget)}</strong><small>Materiales ${money(totalMaterials)} + mano de obra ${money(totalLabor)}</small></div>
      <div class="finance-box"><span>Saldo disponible</span><strong class="${num(f.saldoDisponible) < 0 ? 'text-danger' : ''}">${money(f.saldoDisponible)}</strong><small>Presupuesto − costo real ejecutado</small></div>
      <div class="finance-box"><span>Total pagado</span><strong>${money(f.totalPagado)}</strong><small>Por pagar ${money(f.porPagar)}</small></div>
    </div>

    <div class="section-head">
      <div><h3>Detalle por etapa y actividad</h3><p>Cada fila de actividad muestra sus dos componentes; la fila de total de etapa es su suma.</p></div>
    </div>
    <div class="card card-flush">
      ${stages.length
        ? `<div class="table-wrap">
            <table class="data-table budget-table">
              <thead><tr><th>Etapa / actividad</th><th class="num">Materiales</th><th class="num">Mano de obra</th><th class="num">Presupuesto</th></tr></thead>
              <tbody>${stageRows}</tbody>
              <tfoot><tr><td class="text-right">Presupuesto total del proyecto</td><td class="num">${money(totalMaterials)}</td><td class="num">${money(totalLabor)}</td><td class="num">${money(totalBudget)}</td></tr></tfoot>
            </table>
          </div>`
        : emptyState({
            iconName: 'budget',
            title: 'Todavía no hay etapas ni actividades',
            text: 'Crea etapas y actividades, y luego agrega el presupuesto de materiales y mano de obra dentro de cada actividad.',
            action: '<a class="btn btn-primary" href="#/obra">Ir a actividades</a>',
          })}
    </div>
    <p class="small muted mt-2">Para modificar un presupuesto, abre la actividad y entra en sus pestañas de Materiales o Mano de obra. Las actividades archivadas no forman parte de la base presupuestal vigente.</p>
  `;
}
