import { api } from '../api.js';
import { emptyState, icon, monthLabel, monthShort, progressCell, statusBadge, toastError } from '../ui.js';
import {
  daysUntil,
  esc,
  formatDate,
  formatDateTime,
  money,
  pct,
  compactMoney,
} from '../utils.js';

const CHART_COLORS = ['#0e725a', '#c78736', '#2d6c9c', '#6f5ba8', '#b34e3b', '#4f8b6f', '#a37b2e'];

function chartAvailable() {
  return typeof window.Chart !== 'undefined';
}

function baseTooltip() {
  return {
    backgroundColor: '#10261f',
    titleFont: { size: 11, weight: '600' },
    bodyFont: { size: 11 },
    padding: 10,
    cornerRadius: 8,
    displayColors: true,
    boxPadding: 4,
  };
}

function emptyChart(message, iconName = 'chart') {
  return `<div class="chart-empty">${icon(iconName)}<span>${esc(message)}</span></div>`;
}

function renderUpcoming(proximas) {
  if (!proximas.length) {
    return emptyState({
      iconName: 'calendar',
      title: 'Sin actividades próximas',
      text: 'No hay actividades pendientes con fecha de inicio programada.',
    });
  }
  return `<div class="upcoming-list">${proximas
    .map((item) => {
      const date = new Date(`${item.fecha_inicio}T00:00:00`);
      const days = daysUntil(item.fecha_inicio);
      const when = days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : days != null ? `En ${days} días` : '';
      return `<a class="upcoming-item" href="#/actividad/${item.id}">
        <div class="upcoming-date"><strong>${String(date.getDate()).padStart(2, '0')}</strong><span>${new Intl.DateTimeFormat('es-CO', { month: 'short' }).format(date).replace('.', '')}</span></div>
        <div class="upcoming-info">
          <strong>${esc(item.codigo)} · ${esc(item.nombre)}</strong>
          <span>${esc(item.etapa_nombre)} · ${esc(when)}</span>
        </div>
        <span class="chip">${icon('clock')} ${days != null ? `${days}d` : '—'}</span>
      </a>`;
    })
    .join('')}</div>`;
}

function financeRow({ label, presupuesto, ejecutado, pagado, porPagar }) {
  const hasBudget = presupuesto !== null && presupuesto !== undefined;
  const execution = hasBudget && Number(presupuesto) > 0 ? Math.min(100, (Number(ejecutado) / Number(presupuesto)) * 100) : 0;
  return `<div class="breakdown-row">
    <div class="breakdown-top"><strong>${esc(label)}</strong><span>${money(ejecutado)}</span></div>
    ${hasBudget ? `<div class="mini-bar"><span style="width:${execution}%;"></span></div>` : ''}
    <div class="breakdown-meta">
      <span>${hasBudget ? `Presupuesto ${money(presupuesto)}` : 'Sin presupuesto asignado (gasto general)'}</span>
      <span>Pagado ${money(pagado)}${Number(porPagar) > 0 ? ` · Por pagar ${money(porPagar)}` : ''}</span>
    </div>
  </div>`;
}

export default async function render(root, ctx) {
  let data;
  try {
    data = await api.get(`/proyectos/${ctx.projectId}/dashboard`);
  } catch (error) {
    ctx.toast(error.message, 'error');
    throw error;
  }

  const { finanzas: f, avance: a, graficos: g, proyecto } = data;
  const atrasadas = Number(a.atrasadas || 0);
  const totalActividades = Number(a.totalActividades || 0);
  const porcentajeGeneral = Number(a.porcentajeGeneral || 0);
  const hasBudgetData = g.presupuestoVsReal.some((row) => Number(row.presupuesto) > 0 || Number(row.ejecutado) > 0);
  const hasExpenses = g.gastosCategoria.length > 0;
  const hasMonths = g.gastosMes.length > 0;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Así va tu obra</h2>
        <p>Vista general de ${esc(proyecto.nombre)} al ${formatDate(data.fechaCorte)}. Los indicadores se calculan con la información registrada.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn-secondary" href="#/cronograma">${icon('gantt')} Ver cronograma</a>
        <a class="btn btn-primary" href="#/gastos">${icon('plus')} Registrar gasto</a>
      </div>
    </div>

    <div class="hero-strip">
      <div class="hero-strip-left">
        <div class="hero-icon">${icon('home')}</div>
        <div>
          <h3>${esc(proyecto.nombre)}</h3>
          <p>${proyecto.fecha_inicio ? `${formatDate(proyecto.fecha_inicio)} — ${formatDate(proyecto.fecha_fin_estimada)}` : 'Cronograma por programar'} · Moneda COP</p>
        </div>
      </div>
      <div class="hero-meta">
        <span>Avance general <strong>${pct(porcentajeGeneral, 1)}</strong></span>
        <div class="mini-bar" style="width:130px;"><span style="width:${porcentajeGeneral}%;"></span></div>
        <span><strong>${a.completadas}</strong> de <strong>${totalActividades}</strong> actividades completadas</span>
      </div>
    </div>

    <div class="kpi-grid">
      <article class="kpi-card featured">
        <div class="kpi-top"><span class="kpi-label">Presupuesto total</span><span class="kpi-icon">${icon('wallet')}</span></div>
        <div class="kpi-value">${money(f.presupuestoTotal)}</div>
        <div class="kpi-foot"><span>Materiales ${money(f.presupuestoMateriales)} · Mano de obra ${money(f.presupuestoManoObra)}</span></div>
      </article>
      <article class="kpi-card info">
        <div class="kpi-top"><span class="kpi-label">Costo real ejecutado</span><span class="kpi-icon">${icon('trend')}</span></div>
        <div class="kpi-value">${money(f.totalEjecutado)}</div>
        <div class="kpi-foot" style="display:block;">
          <div class="flex-between" style="margin-bottom:6px;"><span>${pct(f.porcentajeEjecutado, 1)} del presupuesto</span><span>Comprometido</span></div>
          <div class="mini-bar"><span style="width:${Math.min(100, Number(f.porcentajeEjecutado || 0))}%;"></span></div>
        </div>
      </article>
      <article class="kpi-card ok">
        <div class="kpi-top"><span class="kpi-label">Total pagado</span><span class="kpi-icon">${icon('check')}</span></div>
        <div class="kpi-value">${money(f.totalPagado)}</div>
        <div class="kpi-foot"><span>${f.totalEjecutado > 0 ? `${pct((f.totalPagado / f.totalEjecutado) * 100, 0)} del costo real` : 'Sin movimientos pagados'}</span></div>
      </article>
      <article class="kpi-card ${Number(f.saldoDisponible) < 0 ? 'danger' : ''}">
        <div class="kpi-top"><span class="kpi-label">Saldo disponible</span><span class="kpi-icon">${icon('budget')}</span></div>
        <div class="kpi-value ${Number(f.saldoDisponible) < 0 ? 'text-danger' : ''}">${money(f.saldoDisponible)}</div>
        <div class="kpi-foot"><span>Variación ${money(f.variacionPresupuestal, { sign: true })} · Por pagar ${money(f.porPagar)}</span></div>
      </article>
    </div>

    ${atrasadas > 0 ? `<div class="info-banner warning-banner">${icon('alert')}<div><strong>${atrasadas} ${atrasadas === 1 ? 'actividad está atrasada' : 'actividades están atrasadas'}.</strong> Revisa el cronograma para identificar las fechas vencidas.</div></div>` : ''}

    <div class="grid-main-side mb-2">
      <article class="card chart-card">
        <div class="section-head">
          <div><h3>Presupuesto frente a costo real</h3><p>Comparación por concepto. El costo real de materiales y mano de obra corresponde a lo comprometido.</p></div>
        </div>
        ${hasBudgetData && chartAvailable() ? '<div class="chart-wrap"><canvas id="chart-budget"></canvas></div>' : emptyChart('Aún no hay presupuesto ni costos para comparar. Registra materiales, mano de obra o partidas presupuestales.', 'chart')}
      </article>
      <article class="card">
        <div class="section-head">
          <div><h3>Resumen por concepto</h3><p>Presupuestado, comprometido y pagado.</p></div>
        </div>
        <div class="finance-breakdown">
          ${financeRow({ label: 'Materiales', presupuesto: f.presupuestoMateriales, ejecutado: f.materialesComprometidos, pagado: f.materialesPagados, porPagar: f.materialesPorPagar })}
          ${financeRow({ label: 'Mano de obra', presupuesto: f.presupuestoManoObra, ejecutado: f.manoObraComprometida, pagado: f.manoObraPagada, porPagar: f.manoObraPorPagar })}
          ${financeRow({ label: 'Otros gastos', presupuesto: null, ejecutado: f.otrosGastos, pagado: f.otrosGastos, porPagar: 0 })}
        </div>
        <div class="divider"></div>
        <div class="stat-pair">
          <div class="stat"><span>Total pagado</span><strong>${money(f.totalPagado)}</strong></div>
          <div class="stat"><span>Por pagar</span><strong>${money(f.porPagar)}</strong></div>
        </div>
      </article>
    </div>

    <div class="grid-2 mb-2">
      <article class="card chart-card">
        <div class="section-head">
          <div><h3>Distribución de gastos por categoría</h3><p>Solo desembolsos pagados y no anulados.</p></div>
        </div>
        ${hasExpenses && chartAvailable() ? '<div class="chart-wrap"><canvas id="chart-categories"></canvas></div>' : emptyChart('Todavía no hay gastos pagados para distribuir por categoría.', 'expenses')}
      </article>
      <article class="card chart-card">
        <div class="section-head">
          <div><h3>Avance por etapa</h3><p>Promedio ponderado por duración planificada de las actividades activas.</p></div>
        </div>
        ${chartAvailable() && g.avanceEtapas.length ? '<div class="chart-wrap"><canvas id="chart-stages"></canvas></div>' : emptyChart('Crea etapas y actividades para visualizar su avance.', 'gantt')}
      </article>
    </div>

    <div class="grid-main-side mb-2">
      <article class="card chart-card">
        <div class="section-head">
          <div><h3>Evolución de gastos por mes</h3><p>Desembolsos pagados agrupados por fecha de pago.</p></div>
        </div>
        ${hasMonths && chartAvailable() ? '<div class="chart-wrap"><canvas id="chart-months"></canvas></div>' : emptyChart('Cuando registres gastos pagados verás aquí su evolución mensual.', 'trend')}
      </article>
      <article class="card">
        <div class="section-head">
          <div><h3>Próximas actividades</h3><p>Pendientes con inicio programado.</p></div>
          <a class="btn btn-ghost btn-sm" href="#/obra">Ver todas ${icon('chevronRight')}</a>
        </div>
        ${renderUpcoming(a.proximas)}
      </article>
    </div>

    <div class="grid-2">
      <article class="card">
        <div class="section-head">
          <div><h3>Estado de actividades</h3><p>Sobre actividades activas y no eliminadas.</p></div>
        </div>
        <div class="activity-status-grid">
          <div class="status-mini"><span class="dot" style="background:var(--ok);"></span><div><div class="num-big">${a.completadas}</div><div class="meta">Completadas</div></div></div>
          <div class="status-mini"><span class="dot" style="background:var(--info);"></span><div><div class="num-big">${a.enProceso}</div><div class="meta">En proceso</div></div></div>
          <div class="status-mini"><span class="dot" style="background:#9aa9a2;"></span><div><div class="num-big">${a.pendientes}</div><div class="meta">Pendientes</div></div></div>
          <div class="status-mini"><span class="dot" style="background:var(--accent);"></span><div><div class="num-big">${a.suspendidas}</div><div class="meta">Suspendidas</div></div></div>
        </div>
        <div class="flex gap-sm mt-2 flex-wrap">
          <span class="chip">${icon('clock')} ${a.atrasadas} atrasadas</span>
          <span class="chip">${icon('tasks')} ${totalActividades} activas en seguimiento</span>
        </div>
      </article>
      <article class="card">
        <div class="section-head">
          <div><h3>Actividades vencidas</h3><p>Fecha fin anterior a la fecha de corte y sin completar.</p></div>
        </div>
        ${a.vencidas.length
          ? `<div class="upcoming-list">${a.vencidas
              .map(
                (item) => `<a class="upcoming-item" href="#/actividad/${item.id}">
                  <div class="upcoming-date" style="background:var(--danger-soft);color:var(--danger);"><strong>${String(new Date(`${item.fecha_fin}T00:00:00`).getDate()).padStart(2, '0')}</strong><span style="color:var(--danger);">${new Intl.DateTimeFormat('es-CO', { month: 'short' }).format(new Date(`${item.fecha_fin}T00:00:00`)).replace('.', '')}</span></div>
                  <div class="upcoming-info"><strong>${esc(item.codigo)} · ${esc(item.nombre)}</strong><span>${esc(item.etapa_nombre)} · ${progressInline(item.porcentaje_avance)}</span></div>
                  ${statusBadge(item.estado)}
                </a>`,
              )
              .join('')}</div>`
          : emptyState({ iconName: 'check', title: 'Sin actividades vencidas', text: 'Al corte de hoy no hay actividades activas con fecha fin vencida.' })}
      </article>
    </div>

    <p class="small muted mt-3">Indicadores actualizados al ${formatDateTime(data.actualizadoEn)}. Presupuesto, costos y pagos se calculan desde los registros almacenados.</p>
  `;

  if (!chartAvailable()) return;
  const fontFamily = getComputedStyle(document.body).fontFamily;
  const chartDefaults = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 350 },
    font: { family: fontFamily },
  };
  const legend = {
    position: 'bottom',
    labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 7, boxHeight: 7, padding: 16, color: '#687a72', font: { size: 11 } },
  };
  const tooltip = { ...baseTooltip(), callbacks: { label: (context) => `${context.dataset.label}: ${money(context.raw)}` } };

  if (hasBudgetData) {
    ctx.trackChart(
      new window.Chart(document.getElementById('chart-budget'), {
        type: 'bar',
        data: {
          labels: g.presupuestoVsReal.map((row) => row.categoria),
          datasets: [
            { label: 'Presupuestado', data: g.presupuestoVsReal.map((row) => Number(row.presupuesto)), backgroundColor: '#0e725a', borderRadius: 6, maxBarThickness: 38 },
            { label: 'Costo real', data: g.presupuestoVsReal.map((row) => Number(row.ejecutado)), backgroundColor: '#c78736', borderRadius: 6, maxBarThickness: 38 },
          ],
        },
        options: {
          ...chartDefaults,
          plugins: { legend, tooltip },
          scales: {
            x: { grid: { display: false }, ticks: { color: '#687a72', font: { size: 11 } }, border: { display: false } },
            y: { beginAtZero: true, grid: { color: '#edf2ef' }, border: { display: false }, ticks: { callback: (value) => compactMoney(value), color: '#8a9a93', font: { size: 10 } } },
          },
        },
      }),
    );
  }

  if (hasExpenses) {
    ctx.trackChart(
      new window.Chart(document.getElementById('chart-categories'), {
        type: 'doughnut',
        data: {
          labels: g.gastosCategoria.map((row) => row.categoria),
          datasets: [{ data: g.gastosCategoria.map((row) => Number(row.total)), backgroundColor: g.gastosCategoria.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]), borderWidth: 2, borderColor: '#fff', hoverOffset: 5 }],
        },
        options: {
          ...chartDefaults,
          cutout: '66%',
          plugins: { legend: { ...legend, position: 'right' }, tooltip: { ...baseTooltip(), callbacks: { label: (context) => `${context.label}: ${money(context.raw)}` } } },
        },
      }),
    );
  }

  if (g.avanceEtapas.length) {
    const stageLabels = g.avanceEtapas.map((row) => `${row.codigo}. ${row.nombre.length > 24 ? `${row.nombre.slice(0, 23)}…` : row.nombre}`);
    ctx.trackChart(
      new window.Chart(document.getElementById('chart-stages'), {
        type: 'bar',
        data: {
          labels: stageLabels,
          datasets: [{
            label: 'Avance',
            data: g.avanceEtapas.map((row) => Number(row.porcentaje)),
            backgroundColor: g.avanceEtapas.map((row) => (Number(row.porcentaje) >= 100 ? '#0c7a5c' : Number(row.porcentaje) > 0 ? '#2d6c9c' : '#cfded7')),
            borderRadius: 5,
            maxBarThickness: 15,
          }],
        },
        options: {
          ...chartDefaults,
          indexAxis: 'y',
          plugins: { legend: { display: false }, tooltip: { ...baseTooltip(), callbacks: { label: (context) => `${pct(context.raw, 1)} · ${g.avanceEtapas[context.dataIndex].completadas}/${g.avanceEtapas[context.dataIndex].totalActividades} completadas` } } },
          scales: {
            x: { beginAtZero: true, max: 100, grid: { color: '#edf2ef' }, border: { display: false }, ticks: { callback: (value) => `${value}%`, color: '#8a9a93', font: { size: 10 } } },
            y: { grid: { display: false }, border: { display: false }, ticks: { color: '#687a72', font: { size: 10 } } },
          },
        },
      }),
    );
  }

  if (hasMonths) {
    ctx.trackChart(
      new window.Chart(document.getElementById('chart-months'), {
        type: 'bar',
        data: {
          labels: g.gastosMes.map((row) => `${monthShort(row.mes)} ${row.mes.slice(2, 4)}`),
          datasets: [{ label: 'Gastos pagados', data: g.gastosMes.map((row) => Number(row.total)), backgroundColor: '#6ba890', hoverBackgroundColor: '#0e725a', borderRadius: 6, maxBarThickness: 38 }],
        },
        options: {
          ...chartDefaults,
          plugins: { legend: { display: false }, tooltip: { ...baseTooltip(), callbacks: { title: (items) => monthLabel(g.gastosMes[items[0].dataIndex].mes), label: (context) => `Pagado: ${money(context.raw)}` } } },
          scales: {
            x: { grid: { display: false }, border: { display: false }, ticks: { color: '#687a72', font: { size: 10 } } },
            y: { beginAtZero: true, grid: { color: '#edf2ef' }, border: { display: false }, ticks: { callback: (value) => compactMoney(value), color: '#8a9a93', font: { size: 10 } } },
          },
        },
      }),
    );
  }
}

function progressInline(value) {
  return `${pct(value, 0)} de avance`;
}
