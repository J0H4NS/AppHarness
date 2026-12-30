import { api } from '../api.js';
import {
  confirmDialog,
  emptyState,
  formModal,
  icon,
  infoBanner,
  progressCell,
  statusBadge,
  toast,
  toastError,
} from '../ui.js';
import {
  calendarDays,
  errorMessage,
  esc,
  formatDate,
  money,
  num,
  pct,
} from '../utils.js';

const stateLabels = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  completada: 'Completada',
  suspendida: 'Suspendida',
};

function setupDateHints(form, autoFill) {
  const start = form.querySelector('[name="fechaInicio"]');
  const end = form.querySelector('[name="fechaFin"]');
  const duration = form.querySelector('[name="duracionPlanificadaDias"]');
  const hint = form.querySelector('[data-calendar-hint]');
  if (!start || !end || !duration || !hint) return;
  let manual = false;
  duration.addEventListener('input', () => {
    manual = true;
  });
  const update = () => {
    const days = calendarDays(start.value, end.value);
    if (!start.value || !end.value) {
      hint.textContent = 'La duración planificada es independiente de las fechas.';
    } else if (days != null && days > 0) {
      hint.textContent = `Días calendario entre estas fechas: ${days}. La duración planificada se conserva aparte.`;
      if (autoFill && !manual) duration.value = days;
    } else {
      hint.textContent = 'La fecha fin debe ser igual o posterior a la fecha de inicio.';
    }
  };
  start.addEventListener('change', update);
  end.addEventListener('change', update);
  update();
}

function activityFormHtml(activity, stages) {
  const editing = Boolean(activity);
  const stageOptions = stages
    .filter((stage) => stage.activa)
    .map(
      (stage) =>
        `<option value="${stage.id}" ${activity && Number(activity.etapa_id) === Number(stage.id) ? 'selected' : ''}>${esc(stage.codigo)} · ${esc(stage.nombre)}</option>`,
    )
    .join('');
  return `
    <div class="form-grid">
      <label class="field ${editing ? 'span-2' : ''}">
        <span>Etapa</span>
        <select name="etapaId" ${editing ? 'disabled' : ''} required>${stageOptions}</select>
        ${editing ? `<small>La etapa actual es ${esc(activity.etapa_codigo)} · ${esc(activity.etapa_nombre)}.</small>` : ''}
      </label>
      <label class="field"><span>Código</span><input name="codigo" type="text" maxlength="20" value="${esc(activity?.codigo || '')}" placeholder="Ej. 3.4" required /></label>
      <label class="field"><span>Estado</span>
        <select name="estado">
          ${Object.entries(stateLabels).map(([value, label]) => `<option value="${value}" ${(activity?.estado || 'pendiente') === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
      </label>
      <label class="field span-2"><span>Nombre de la actividad</span><input name="nombre" type="text" maxlength="180" value="${esc(activity?.nombre || '')}" placeholder="Descripción clara de la actividad" required /></label>
      <label class="field"><span>Fecha de inicio</span><input name="fechaInicio" type="date" value="${esc(activity?.fecha_inicio || '')}" /></label>
      <label class="field"><span>Fecha de finalización</span><input name="fechaFin" type="date" value="${esc(activity?.fecha_fin || '')}" /></label>
      <label class="field">
        <span>Duración planificada (días)</span>
        <input name="duracionPlanificadaDias" type="number" min="1" step="1" value="${activity?.duracion_planificada_dias ?? ''}" placeholder="Se calcula si lo dejas vacío" />
        <small data-calendar-hint>La duración planificada es independiente de las fechas.</small>
      </label>
      <label class="field">
        <span>Porcentaje de avance</span>
        <div class="input-group"><input name="porcentajeAvance" type="number" min="0" max="100" step="0.01" value="${esc(activity?.porcentaje_avance ?? '0')}" /><span class="input-suffix">%</span></div>
        <small>Si está completada se registra 100 %.</small>
      </label>
      <label class="field span-2"><span>Descripción</span><textarea name="descripcion" rows="2" maxlength="5000" placeholder="Alcance o detalle opcional">${esc(activity?.descripcion || '')}</textarea></label>
      <label class="field span-2"><span>Observaciones</span><textarea name="observaciones" rows="2" maxlength="5000" placeholder="Notas operativas opcional">${esc(activity?.observaciones || '')}</textarea></label>
    </div>`;
}

export function openActivityModal({ activity = null, stages, ctx }) {
  const editing = Boolean(activity);
  formModal({
    title: editing ? 'Editar actividad' : 'Nueva actividad',
    subtitle: editing
      ? 'Los cambios de fechas, estado y avance quedan registrados en el historial.'
      : 'Cada actividad conserva sus propias fechas, duración, avance y finanzas.',
    size: 'lg',
    body: activityFormHtml(activity, stages),
    submitLabel: editing ? 'Guardar cambios' : 'Crear actividad',
    onMount: ({ form }) => setupDateHints(form, !editing),
    onSubmit: async (formData) => {
      const payload = {
        codigo: String(formData.get('codigo') || '').trim(),
        nombre: String(formData.get('nombre') || '').trim(),
        estado: formData.get('estado'),
        fechaInicio: formData.get('fechaInicio') || null,
        fechaFin: formData.get('fechaFin') || null,
        porcentajeAvance: Number(formData.get('porcentajeAvance') || 0),
        descripcion: formData.get('descripcion') || null,
        observaciones: formData.get('observaciones') || null,
      };
      if (!payload.codigo || !payload.nombre) {
        throw new Error('El código y el nombre de la actividad son obligatorios.');
      }
      const durationText = String(formData.get('duracionPlanificadaDias') || '').trim();
      if (durationText) payload.duracionPlanificadaDias = Number(durationText);
      if (editing) {
        if (!durationText) payload.duracionPlanificadaDias = null;
        await api.patch(`/actividades/${activity.id}`, payload);
        toast('Actividad actualizada.');
      } else {
        payload.etapaId = Number(formData.get('etapaId'));
        if (!payload.etapaId) throw new Error('Selecciona una etapa.');
        await api.post(`/etapas/${payload.etapaId}/actividades`, payload);
        toast('Actividad creada.');
      }
      ctx.reload();
    },
  });
}

export function openProgressModal(activity, ctx) {
  formModal({
    title: `Registrar avance · ${activity.codigo}`,
    subtitle: activity.nombre,
    size: 'sm',
    body: `
      <div class="stack">
        <label class="field"><span>Porcentaje de avance</span>
          <div class="input-group"><input name="porcentajeAvance" type="number" min="0" max="100" step="0.01" value="${esc(activity.porcentaje_avance)}" required /><span class="input-suffix">%</span></div>
        </label>
        <label class="field"><span>Estado</span>
          <select name="estado">
            ${Object.entries(stateLabels).map(([value, label]) => `<option value="${value}" ${activity.estado === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>Nota del avance</span><textarea name="notaAvance" rows="3" maxlength="500" placeholder="Ej. Se terminó el vaciado de la placa."></textarea><small>Opcional. Queda guardada en el historial.</small></label>
      </div>`,
    submitLabel: 'Guardar avance',
    onSubmit: async (formData) => {
      const payload = {
        porcentajeAvance: Number(formData.get('porcentajeAvance')),
        estado: formData.get('estado'),
        notaAvance: formData.get('notaAvance') || null,
      };
      await api.patch(`/actividades/${activity.id}`, payload);
      toast('Avance registrado en el historial.');
      ctx.reload();
    },
  });
}

async function archiveActivity(activity, ctx) {
  const confirmed = await confirmDialog({
    title: 'Eliminar actividad',
    message: `
      <p>¿Eliminar <strong>${esc(activity.codigo)} · ${esc(activity.nombre)}</strong>?</p>
      <p class="small muted mt-1">Se archivará lógicamente y dejará de aparecer en la operación. <strong>No se borrarán</strong> sus materiales, compras, mano de obra, pagos ni historial.</p>
      ${Number(activity.costo_materiales) + Number(activity.costo_mano_obra) + Number(activity.otros_gastos) > 0 ? '<p class="small text-warning mt-1">Esta actividad tiene movimientos financieros; permanecerán en los informes históricos.</p>' : ''}`,
    confirmLabel: 'Sí, eliminar',
  });
  if (!confirmed) return;
  try {
    await api.delete(`/actividades/${activity.id}`);
    toast('Actividad archivada. Su historial se conserva.');
    ctx.reload();
  } catch (error) {
    toastError(error);
  }
}

export default async function render(root, ctx) {
  let stages;
  let activities;
  try {
    [stages, activities] = await Promise.all([
      api.get(`/proyectos/${ctx.projectId}/etapas`),
      api.get(`/proyectos/${ctx.projectId}/actividades`),
    ]);
  } catch (error) {
    toastError(error);
    throw error;
  }

  const activeStages = stages.filter((stage) => stage.activa);
  const totals = {
    total: activities.length,
    activas: activities.filter((activity) => Boolean(activity.activa)).length,
    presupuesto: activities.filter((activity) => activity.eliminada_en == null).reduce((sum, activity) => sum + num(activity.presupuesto_materiales) + num(activity.presupuesto_mano_obra), 0),
    ejecutado: activities.reduce((sum, activity) => sum + num(activity.costo_materiales) + num(activity.costo_mano_obra) + num(activity.otros_gastos), 0),
  };

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Actividades de obra</h2>
        <p>Etapas, fechas, duración, estado y avance de cada actividad. Las fechas y la duración planificada se administran de forma independiente.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-secondary" type="button" data-new-stage>${icon('layers')} Nueva etapa</button>
        <button class="btn btn-primary" type="button" data-new-activity ${activeStages.length ? '' : 'disabled'}>${icon('plus')} Nueva actividad</button>
      </div>
    </div>

    ${activeStages.length ? '' : infoBanner('No hay etapas activas. Crea o activa una etapa para poder agregar actividades.', 'warning')}

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Actividades registradas</span><span class="kpi-icon">${icon('tasks')}</span></div><div class="kpi-value">${totals.total}</div><div class="kpi-foot">${totals.activas} activas en el seguimiento</div></div>
      <div class="kpi-card ok"><div class="kpi-top"><span class="kpi-label">Etapas del proyecto</span><span class="kpi-icon">${icon('layers')}</span></div><div class="kpi-value">${stages.length}</div><div class="kpi-foot">${activeStages.length} activas</div></div>
      <div class="kpi-card info"><div class="kpi-top"><span class="kpi-label">Presupuesto en actividades</span><span class="kpi-icon">${icon('budget')}</span></div><div class="kpi-value">${money(totals.presupuesto)}</div><div class="kpi-foot">Materiales + mano de obra presupuestados</div></div>
      <div class="kpi-card ${totals.ejecutado > totals.presupuesto && totals.presupuesto > 0 ? 'danger' : ''}"><div class="kpi-top"><span class="kpi-label">Costo real ejecutado</span><span class="kpi-icon">${icon('trend')}</span></div><div class="kpi-value">${money(totals.ejecutado)}</div><div class="kpi-foot">Compras, compromisos de mano de obra y otros gastos</div></div>
    </div>

    <div class="filter-bar">
      <label class="field search"><span>Buscar</span><div class="search-wrap">${icon('search')}<input type="text" data-filter-q placeholder="Código, actividad o etapa..." autocomplete="off" /></div></label>
      <label class="field"><span>Etapa</span><select data-filter-stage><option value="">Todas las etapas</option>${stages.map((stage) => `<option value="${stage.id}">${esc(stage.codigo)} · ${esc(stage.nombre)}</option>`).join('')}</select></label>
      <label class="field"><span>Estado</span><select data-filter-status><option value="">Todos los estados</option>${Object.entries(stateLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>
      <label class="field"><span>Activa</span><select data-filter-active><option value="">Todas</option><option value="true">Solo activas</option><option value="false">Solo inactivas</option></select></label>
    </div>

    <div class="card card-flush">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Actividad</th>
              <th>Fechas</th>
              <th>Duración</th>
              <th>Estado</th>
              <th>Avance</th>
              <th class="num">Presupuesto / costo real</th>
              <th>Activa</th>
              <th class="actions">Acciones</th>
            </tr>
          </thead>
          <tbody data-rows></tbody>
        </table>
      </div>
      <div class="table-footer"><span data-count></span><span>Los importes están en COP.</span></div>
    </div>
  `;

  const tbody = root.querySelector('[data-rows]');
  const countEl = root.querySelector('[data-count]');
  const filterQ = root.querySelector('[data-filter-q]');
  const filterStage = root.querySelector('[data-filter-stage]');
  const filterStatus = root.querySelector('[data-filter-status]');
  const filterActive = root.querySelector('[data-filter-active]');

  function filtered() {
    const q = filterQ.value.trim().toLowerCase();
    return activities.filter((activity) => {
      if (q) {
        const haystack = `${activity.codigo} ${activity.nombre} ${activity.etapa_nombre}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (filterStage.value && Number(activity.etapa_id) !== Number(filterStage.value)) return false;
      if (filterStatus.value && activity.estado !== filterStatus.value) return false;
      if (filterActive.value === 'true' && !activity.activa) return false;
      if (filterActive.value === 'false' && activity.activa) return false;
      return true;
    });
  }

  function paintRows() {
    const rows = filtered();
    countEl.textContent = `Mostrando ${rows.length} de ${activities.length} actividades.`;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8">${emptyState({
        iconName: 'tasks',
        title: 'No hay actividades con estos filtros',
        text: activities.length ? 'Ajusta la búsqueda o los filtros para ver otras actividades.' : 'Crea la primera actividad para comenzar el seguimiento de la obra.',
      })}</td></tr>`;
      return;
    }
    const grouped = new Map();
    rows.forEach((activity) => {
      const key = Number(activity.etapa_id);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(activity);
    });
    const stageOrder = new Map(stages.map((stage, index) => [Number(stage.id), index]));
    const orderedStageIds = [...grouped.keys()].sort(
      (a, b) => (stageOrder.get(a) ?? Number.MAX_SAFE_INTEGER) - (stageOrder.get(b) ?? Number.MAX_SAFE_INTEGER),
    );

    tbody.innerHTML = orderedStageIds
      .map((stageId) => {
        const stage = stages.find((item) => Number(item.id) === stageId);
        const stageActivities = activities.filter((activity) => Number(activity.etapa_id) === stageId);
        const stageBudget = stageActivities.reduce(
          (sum, activity) => sum + num(activity.presupuesto_materiales) + num(activity.presupuesto_mano_obra),
          0,
        );
        const visible = grouped.get(stageId);
        const stageHeader = `<tr class="stage-group-row"><td colspan="8">
          <div class="stage-group-inner">
            <div class="stage-group-name"><span class="stage-code">${esc(stage?.codigo || '')}</span><strong>${esc(stage?.nombre || '')}</strong><span class="tag">Actividad principal</span><span class="muted small">${visible.length} de ${stageActivities.length} actividades visibles</span></div>
            <div class="stage-group-total">Presupuesto de la etapa <strong>${money(stageBudget)}</strong></div>
          </div>
        </td></tr>`;
        const activityRows = visible
          .map((activity) => {
        const budget = num(activity.presupuesto_materiales) + num(activity.presupuesto_mano_obra);
        const real = num(activity.costo_materiales) + num(activity.costo_mano_obra) + num(activity.otros_gastos);
        return `<tr class="${activity.activa ? '' : 'row-muted'}" data-activity="${activity.id}">
          <td>
            <div class="two-line"><span class="stage-code index">${esc(activity.codigo)}</span><div><div class="cell-title">${esc(activity.nombre)}</div><div class="cell-sub">${esc(activity.etapa_codigo)} · ${esc(activity.etapa_nombre)}</div></div></div>
          </td>
          <td class="nowrap"><div class="cell-title">${formatDate(activity.fecha_inicio)}</div><div class="cell-sub">${formatDate(activity.fecha_fin)}</div></td>
          <td><div class="cell-title">${activity.duracion_planificada_dias ?? '—'} días</div><div class="cell-sub">plan · ${activity.duracion_calendario_dias ?? '—'} calendario</div></td>
          <td>${statusBadge(activity.estado)}</td>
          <td>${progressCell(activity.porcentaje_avance)}</td>
          <td class="num"><div class="cell-title">${money(budget)}</div><div class="cell-sub ${real > budget && budget > 0 ? 'text-danger' : ''}">${money(real)} real</div></td>
          <td>${activity.activa ? '<span class="badge ok">Activa</span>' : '<span class="badge neutral">Inactiva</span>'}</td>
          <td class="actions">
            <div class="table-actions">
              <a class="btn btn-ghost btn-icon btn-sm" href="#/actividad/${activity.id}" title="Ver actividad">${icon('eye')}</a>
              <button class="btn btn-ghost btn-icon btn-sm" type="button" data-edit title="Editar">${icon('edit')}</button>
              <button class="btn btn-ghost btn-icon btn-sm" type="button" data-progress title="Registrar avance">${icon('trend')}</button>
              <button class="btn btn-ghost btn-icon btn-sm" type="button" data-toggle title="${activity.activa ? 'Desactivar' : 'Activar'}">${icon(activity.activa ? 'x' : 'check')}</button>
              <button class="btn btn-ghost btn-icon btn-sm text-danger" type="button" data-delete title="Eliminar">${icon('trash')}</button>
            </div>
          </td>
        </tr>`;
          })
          .join('');
        return stageHeader + activityRows;
      })
      .join('');
  }

  tbody.addEventListener('click', async (event) => {
    const row = event.target.closest('[data-activity]');
    if (!row) return;
    const activity = activities.find((item) => Number(item.id) === Number(row.dataset.activity));
    if (!activity) return;
    if (event.target.closest('[data-edit]')) {
      openActivityModal({ activity, stages, ctx });
    } else if (event.target.closest('[data-progress]')) {
      openProgressModal(activity, ctx);
    } else if (event.target.closest('[data-toggle]')) {
      try {
        await api.patch(`/actividades/${activity.id}`, { activa: !activity.activa });
        toast(activity.activa ? 'Actividad desactivada. Su historial se conserva.' : 'Actividad activada.');
        ctx.reload();
      } catch (error) {
        toastError(error);
      }
    } else if (event.target.closest('[data-delete]')) {
      await archiveActivity(activity, ctx);
    }
  });

  [filterQ, filterStage, filterStatus, filterActive].forEach((control) => {
    control.addEventListener(control === filterQ ? 'input' : 'change', paintRows);
  });

  root.querySelector('[data-new-stage]').addEventListener('click', () => {
    formModal({
      title: 'Nueva etapa',
      subtitle: 'Agrupa actividades de una misma fase de la obra.',
      size: 'sm',
      body: `
        <div class="form-grid">
          <label class="field"><span>Código</span><input name="codigo" type="text" maxlength="20" placeholder="Ej. 11" required /></label>
          <label class="field span-2"><span>Nombre de la etapa</span><input name="nombre" type="text" maxlength="160" placeholder="Ej. ACABADOS FINALES" required /></label>
          <label class="field span-2"><span>Descripción</span><textarea name="descripcion" rows="2" maxlength="5000" placeholder="Opcional"></textarea></label>
        </div>`,
      submitLabel: 'Crear etapa',
      onSubmit: async (formData) => {
        const payload = {
          codigo: String(formData.get('codigo') || '').trim(),
          nombre: String(formData.get('nombre') || '').trim(),
          descripcion: formData.get('descripcion') || null,
        };
        if (!payload.codigo || !payload.nombre) throw new Error('El código y el nombre son obligatorios.');
        await api.post(`/proyectos/${ctx.projectId}/etapas`, payload);
        toast('Etapa creada.');
        ctx.reload();
      },
    });
  });

  root.querySelector('[data-new-activity]')?.addEventListener('click', () => {
    if (!activeStages.length) return;
    openActivityModal({ stages, ctx });
  });

  paintRows();
}
