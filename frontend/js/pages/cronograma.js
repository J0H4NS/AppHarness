import { api } from '../api.js';
import { emptyState, icon, toastError } from '../ui.js';
import { esc, formatDate, num, pct } from '../utils.js';

const DAY = 86_400_000;

function dateMs(value) {
  if (!value) return null;
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return null;
  return Date.UTC(year, month - 1, day);
}

function todayMs() {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

function monthStart(ms) {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

function nextMonth(ms) {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const STATUS_LABEL = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  completada: 'Completada',
  suspendida: 'Suspendida',
};

export default async function render(root, ctx) {
  let data;
  try {
    data = await api.get(`/proyectos/${ctx.projectId}/cronograma`);
  } catch (error) {
    toastError(error);
    throw error;
  }
  const { proyecto, etapas, actividades, fechaCorte } = data;
  const dated = actividades.filter((activity) => activity.fecha_inicio && activity.fecha_fin);
  const allStart = dated.length ? Math.min(...dated.map((activity) => dateMs(activity.fecha_inicio))) : null;
  const allEnd = dated.length ? Math.max(...dated.map((activity) => dateMs(activity.fecha_fin))) : null;

  if (!dated.length) {
    root.innerHTML = `
      <div class="page-head">
        <div><h2>Cronograma de obra</h2><p>Vista tipo Gantt de etapas y actividades.</p></div>
        <div class="page-actions"><a class="btn btn-primary" href="#/obra">${icon('tasks')} Ir a actividades</a></div>
      </div>
      <div class="card">${emptyState({
        iconName: 'gantt',
        title: 'Todavía no hay fechas para graficar',
        text: 'Asigna fecha de inicio y finalización a las actividades para visualizar el cronograma general.',
        action: '<a class="btn btn-primary" href="#/obra">Programar actividades</a>',
      })}</div>`;
    return;
  }

  const gridStart = monthStart(allStart);
  const gridEnd = nextMonth(allEnd);
  const totalMs = gridEnd - gridStart;
  const today = todayMs();
  const todayPct = today >= gridStart && today <= gridEnd ? ((today - gridStart) / totalMs) * 100 : null;
  const pos = (ms) => ((ms - gridStart) / totalMs) * 100;

  const months = [];
  let cursor = gridStart;
  while (cursor < gridEnd) {
    const next = nextMonth(cursor);
    months.push({
      start: cursor,
      end: next,
      width: ((next - cursor) / totalMs) * 100,
      label: capitalize(new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(cursor))),
    });
    cursor = next;
  }
  let cumulative = 0;
  const gridLines = months
    .map((month) => {
      const line = cumulative;
      cumulative += month.width;
      return `<span class="gantt-grid-line" style="left:${line}%;"></span>`;
    })
    .join('');
  const todayHeader = todayPct != null ? `<div class="gantt-today" style="left:${todayPct}%;"></div>` : '';
  const todayLane = todayPct != null ? `<div class="gantt-today-line" style="left:${todayPct}%;"></div>` : '';

  const rows = etapas
    .map((stage) => {
      const stageActivities = actividades.filter((activity) => Number(activity.etapa_id) === Number(stage.id));
      const stageDated = stageActivities.filter((activity) => activity.fecha_inicio && activity.fecha_fin);
      const stageStart = stageDated.length ? Math.min(...stageDated.map((activity) => dateMs(activity.fecha_inicio))) : null;
      const stageEnd = stageDated.length ? Math.max(...stageDated.map((activity) => dateMs(activity.fecha_fin))) : null;
      const activeStageActivities = stageActivities.filter((activity) => activity.activa);
      const weightSum = activeStageActivities.reduce((sum, activity) => sum + (activity.duracion_planificada_dias ?? 1), 0);
      const stagePct = weightSum > 0 ? activeStageActivities.reduce((sum, activity) => sum + num(activity.porcentaje_avance) * (activity.duracion_planificada_dias ?? 1), 0) / weightSum : 0;
      const stageBar = stageStart != null && stageEnd != null
        ? `<div class="gantt-bar stage-summary" style="left:${pos(stageStart)}%;width:${Math.max(pos(stageEnd + DAY) - pos(stageStart), 0.7)}%;"><span class="gantt-bar-progress" style="width:${stagePct}%;"></span></div>`
        : '';

      const activityRows = stageActivities
        .map((activity) => {
          const start = dateMs(activity.fecha_inicio);
          const end = dateMs(activity.fecha_fin);
          const hasDates = start != null && end != null && end >= start;
          const left = hasDates ? pos(start) : 0;
          const width = hasDates ? Math.max(pos(end + DAY) - pos(start), 0.55) : 0;
          const barLabel = hasDates && width > 3
            ? `<span class="gantt-bar-label" style="left:${Math.min(left + width + 0.6, 93)}%;">${pct(activity.porcentaje_avance)}</span>`
            : '';
          const statusText = STATUS_LABEL[activity.estado] || activity.estado;
          const subtitle = `${formatDate(activity.fecha_inicio)} → ${formatDate(activity.fecha_fin)} · ${activity.duracion_planificada_dias ?? '—'} d plan${activity.activa ? '' : ' · Inactiva'}`;
          const bar = hasDates
            ? `<div class="gantt-bar st-${activity.estado} ${activity.atrasada ? 'overdue' : ''}" style="left:${left}%;width:${width}%;" title="${esc(`${activity.codigo} ${activity.nombre} · ${statusText} · ${pct(activity.porcentaje_avance, 1)} · ${formatDate(activity.fecha_inicio)} a ${formatDate(activity.fecha_fin)}`)}"><span class="gantt-bar-progress" style="width:${Math.min(100, num(activity.porcentaje_avance))}%;"></span></div>${barLabel}`
            : '<div class="gantt-empty-lane">Sin fechas programadas</div>';
          return `<div class="gantt-row ${activity.activa ? '' : 'inactive'}" data-activity-id="${activity.id}">
            <div class="gantt-label">
              <div class="gantt-label-top"><span class="stage-code">${esc(activity.codigo)}</span><strong title="${esc(activity.nombre)}">${esc(activity.nombre)}</strong></div>
              <div class="gantt-label-sub"><span>${esc(subtitle)}</span>${activity.atrasada ? '<span class="text-danger strong">Atrasada</span>' : ''}${activity.no_iniciada ? '<span>No iniciada</span>' : ''}</div>
            </div>
            <div class="gantt-lane">
              <div class="gantt-grid-lines">${gridLines}</div>
              ${todayLane}
              ${bar}
            </div>
          </div>`;
        })
        .join('');

      return `<div class="gantt-stage-row">
          <div class="gantt-stage-label"><span class="stage-code">${esc(stage.codigo)}</span><span class="label-text" title="${esc(stage.nombre)}">${esc(stage.nombre)}</span><span>${pct(stagePct)}</span></div>
          <div class="gantt-lane">
            <div class="gantt-grid-lines">${gridLines}</div>
            ${todayLane}
            ${stageBar}
          </div>
        </div>${activityRows}`;
    })
    .join('');

  const counts = {
    total: actividades.filter((activity) => activity.activa).length,
    atrasadas: actividades.filter((activity) => activity.atrasada).length,
    noIniciadas: actividades.filter((activity) => activity.no_iniciada).length,
  };

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Cronograma general de obra</h2>
        <p>Vista tipo Gantt de ${esc(proyecto.nombre)}. Cada barra muestra la duración planificada entre fechas y su relleno representa el porcentaje de avance.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn-secondary" href="#/obra">${icon('tasks')} Gestionar actividades</a>
      </div>
    </div>

    <div class="hero-strip">
      <div class="hero-strip-left">
        <div class="hero-icon">${icon('gantt')}</div>
        <div>
          <h3>${formatDate(proyecto.fecha_inicio)} — ${formatDate(proyecto.fecha_fin_estimada)}</h3>
          <p>${etapas.length} etapas · ${actividades.length} actividades · ${counts.atrasadas} atrasada(s) · ${counts.noIniciadas} por iniciar</p>
        </div>
      </div>
      <div class="hero-meta"><span>Corte: <strong>${formatDate(fechaCorte)}</strong></span></div>
    </div>

    <div class="gantt-toolbar">
      <div class="gantt-legend">
        <span><span class="legend-dot" style="background:#0c7a5c;"></span>Completada</span>
        <span><span class="legend-dot" style="background:#2d6c9c;"></span>En proceso</span>
        <span><span class="legend-dot" style="background:#779d8f;"></span>Pendiente</span>
        <span><span class="legend-dot" style="background:#c78736;"></span>Suspendida</span>
        <span><span class="legend-dot" style="background:#fff;border:2px solid #b63d32;"></span>Atrasada (borde rojo)</span>
        <span><span class="legend-dot" style="background:#d5dfda;"></span>Inactiva (atenuada)</span>
      </div>
    </div>

    <div class="gantt-scroll">
      <div class="gantt">
        <div class="gantt-header">
          <div class="gantt-header-label">Etapa / actividad</div>
          <div class="gantt-months">
            ${months.map((month) => `<div class="gantt-month" style="flex:0 0 ${month.width}%;width:${month.width}%;">${esc(month.label)}</div>`).join('')}
            ${todayHeader}
          </div>
        </div>
        ${rows}
      </div>
    </div>
    <p class="small muted mt-2">La línea naranja marca la fecha de corte. Las actividades sin fechas se muestran sin barra y se pueden programar desde Actividades.</p>
  `;

  root.querySelectorAll('.gantt-row').forEach((row) => {
    row.addEventListener('click', () => ctx.navigate(`#/actividad/${row.dataset.activityId}`));
    row.style.cursor = 'pointer';
  });
}
