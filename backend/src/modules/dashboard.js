import { Router } from 'express';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { ApiError, asyncRoute, ok, parseId, todayInTimeZone } from '../lib/http.js';
import { many, one } from '../lib/db-helpers.js';

export const dashboardRouter = Router();

const n = (value) => Number(value ?? 0);

async function requireProject(id) {
  const project = await one(pool, 'SELECT * FROM proyectos WHERE id = ?', [id]);
  if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
  return project;
}

export async function loadFinanceSummary(projectId) {
  const budgetMaterials = await one(
    pool,
    `SELECT COALESCE(SUM(am.cantidad_presupuestada * am.precio_unitario_presupuestado), 0) AS valor
     FROM actividad_materiales am
     JOIN actividades a ON a.id = am.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     WHERE e.proyecto_id = ? AND a.eliminada_en IS NULL`,
    [projectId],
  );
  const budgetLabor = await one(
    pool,
    `SELECT COALESCE(SUM(mo.valor_presupuestado), 0) AS valor
     FROM mano_obra mo
     JOIN actividades a ON a.id = mo.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     WHERE e.proyecto_id = ? AND a.eliminada_en IS NULL`,
    [projectId],
  );
  const budgetOthers = await one(
    pool,
    `SELECT COALESCE(SUM(valor_presupuestado), 0) AS valor
     FROM presupuesto_partidas WHERE proyecto_id = ? AND activo = 1`,
    [projectId],
  );
  const materialCommitted = await one(
    pool,
    `SELECT COALESCE(SUM(c.cantidad * c.precio_unitario), 0) AS valor
     FROM compras_materiales c
     JOIN actividad_materiales am ON am.id = c.actividad_material_id
     JOIN actividades a ON a.id = am.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     WHERE e.proyecto_id = ? AND c.anulada_en IS NULL`,
    [projectId],
  );
  const materialPaid = await one(
    pool,
    `SELECT COALESCE(SUM(valor), 0) AS valor
     FROM gastos WHERE proyecto_id = ? AND origen = 'compra_material' AND anulado_en IS NULL`,
    [projectId],
  );
  const laborCommitted = await one(
    pool,
    `SELECT COALESCE(SUM(mo.valor_comprometido), 0) AS valor
     FROM mano_obra mo
     JOIN actividades a ON a.id = mo.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     WHERE e.proyecto_id = ?`,
    [projectId],
  );
  const laborPaid = await one(
    pool,
    `SELECT COALESCE(SUM(valor), 0) AS valor
     FROM gastos WHERE proyecto_id = ? AND origen = 'pago_mano_obra' AND anulado_en IS NULL`,
    [projectId],
  );
  const otherPaid = await one(
    pool,
    `SELECT COALESCE(SUM(valor), 0) AS valor
     FROM gastos WHERE proyecto_id = ? AND origen = 'manual' AND anulado_en IS NULL`,
    [projectId],
  );

  const presupuestoMateriales = n(budgetMaterials.valor);
  const presupuestoManoObra = n(budgetLabor.valor);
  const presupuestoOtros = n(budgetOthers.valor);
  const materialesComprometidos = n(materialCommitted.valor);
  const materialesPagados = n(materialPaid.valor);
  const manoObraComprometida = n(laborCommitted.valor);
  const manoObraPagada = n(laborPaid.valor);
  const otrosGastos = n(otherPaid.valor);
  const presupuestoTotal = presupuestoMateriales + presupuestoManoObra + presupuestoOtros;
  const totalEjecutado = materialesComprometidos + manoObraComprometida + otrosGastos;
  const totalPagado = materialesPagados + manoObraPagada + otrosGastos;
  const porPagar =
    Math.max(materialesComprometidos - materialesPagados, 0) +
    Math.max(manoObraComprometida - manoObraPagada, 0);

  return {
    presupuestoTotal: round2(presupuestoTotal),
    presupuestoMateriales: round2(presupuestoMateriales),
    presupuestoManoObra: round2(presupuestoManoObra),
    presupuestoOtros: round2(presupuestoOtros),
    materialesComprometidos: round2(materialesComprometidos),
    materialesPagados: round2(materialesPagados),
    materialesPorPagar: round2(Math.max(materialesComprometidos - materialesPagados, 0)),
    manoObraComprometida: round2(manoObraComprometida),
    manoObraPagada: round2(manoObraPagada),
    manoObraPorPagar: round2(Math.max(manoObraComprometida - manoObraPagada, 0)),
    otrosGastos: round2(otrosGastos),
    totalComprometido: round2(totalEjecutado),
    totalEjecutado: round2(totalEjecutado),
    totalPagado: round2(totalPagado),
    porPagar: round2(porPagar),
    saldoDisponible: round2(presupuestoTotal - totalEjecutado),
    variacionPresupuestal: round2(totalEjecutado - presupuestoTotal),
    porcentajeEjecutado: presupuestoTotal > 0 ? round2((totalEjecutado / presupuestoTotal) * 100) : 0,
  };
}

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

dashboardRouter.get(
  '/proyectos/:id/dashboard',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await requireProject(projectId);
    const today = todayInTimeZone(env.APP_TIMEZONE);
    const finance = await loadFinanceSummary(projectId);

    const activityCounts = await one(
      pool,
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(a.estado = 'completada'), 0) AS completadas,
         COALESCE(SUM(a.estado = 'en_proceso'), 0) AS en_proceso,
         COALESCE(SUM(a.estado = 'pendiente'), 0) AS pendientes,
         COALESCE(SUM(a.estado = 'suspendida'), 0) AS suspendidas,
         COALESCE(SUM(a.fecha_fin IS NOT NULL AND a.fecha_fin < ? AND a.estado <> 'completada'), 0) AS atrasadas
       FROM actividades a JOIN etapas e ON e.id = a.etapa_id
       WHERE e.proyecto_id = ? AND a.eliminada_en IS NULL AND a.activa = 1`,
      [today, projectId],
    );

    const generalProgress = await one(
      pool,
      `SELECT COALESCE(ROUND(
          SUM(a.porcentaje_avance * COALESCE(a.duracion_planificada_dias, 1)) /
          NULLIF(SUM(COALESCE(a.duracion_planificada_dias, 1)), 0), 2), 0) AS porcentaje
       FROM actividades a JOIN etapas e ON e.id = a.etapa_id
       WHERE e.proyecto_id = ? AND a.eliminada_en IS NULL AND a.activa = 1`,
      [projectId],
    );

    const upcoming = await many(
      pool,
      `SELECT a.id, a.codigo, a.nombre, a.fecha_inicio, a.fecha_fin, a.estado,
         a.porcentaje_avance, a.duracion_planificada_dias, e.nombre AS etapa_nombre,
         e.codigo AS etapa_codigo
       FROM actividades a JOIN etapas e ON e.id = a.etapa_id
       WHERE e.proyecto_id = ? AND a.eliminada_en IS NULL AND a.activa = 1
         AND a.estado = 'pendiente' AND a.fecha_inicio IS NOT NULL AND a.fecha_inicio >= ?
       ORDER BY a.fecha_inicio, a.orden, a.id LIMIT 6`,
      [projectId, today],
    );

    const expiringSoon = await many(
      pool,
      `SELECT a.id, a.codigo, a.nombre, a.fecha_inicio, a.fecha_fin, a.estado,
         a.porcentaje_avance, a.duracion_planificada_dias, e.nombre AS etapa_nombre,
         e.codigo AS etapa_codigo
       FROM actividades a JOIN etapas e ON e.id = a.etapa_id
       WHERE e.proyecto_id = ? AND a.eliminada_en IS NULL AND a.activa = 1
         AND a.estado <> 'completada' AND a.fecha_fin IS NOT NULL AND a.fecha_fin < ?
       ORDER BY a.fecha_fin, a.id LIMIT 5`,
      [projectId, today],
    );

    const stageProgress = await many(
      pool,
      `SELECT e.id, e.codigo, e.nombre,
         COALESCE(ROUND(
           SUM(CASE WHEN a.id IS NOT NULL THEN a.porcentaje_avance * COALESCE(a.duracion_planificada_dias, 1) ELSE 0 END) /
           NULLIF(SUM(CASE WHEN a.id IS NOT NULL THEN COALESCE(a.duracion_planificada_dias, 1) ELSE 0 END), 0), 2), 0) AS porcentaje,
         COUNT(a.id) AS total_actividades,
         COALESCE(SUM(a.estado = 'completada'), 0) AS completadas
       FROM etapas e
       LEFT JOIN actividades a ON a.etapa_id = e.id AND a.eliminada_en IS NULL AND a.activa = 1
       WHERE e.proyecto_id = ? AND e.eliminada_en IS NULL
       GROUP BY e.id
       ORDER BY e.orden, e.codigo, e.id`,
      [projectId],
    );

    const byCategory = await many(
      pool,
      `SELECT categoria, ROUND(SUM(valor), 2) AS total
       FROM gastos WHERE proyecto_id = ? AND anulado_en IS NULL
       GROUP BY categoria ORDER BY total DESC, categoria`,
      [projectId],
    );

    const byMonth = await many(
      pool,
      `SELECT DATE_FORMAT(fecha, '%Y-%m') AS mes, ROUND(SUM(valor), 2) AS total
       FROM gastos WHERE proyecto_id = ? AND anulado_en IS NULL
       GROUP BY DATE_FORMAT(fecha, '%Y-%m') ORDER BY mes`,
      [projectId],
    );

    return ok(res, {
      proyecto: project,
      fechaCorte: today,
      finanzas: finance,
      avance: {
        porcentajeGeneral: n(generalProgress.porcentaje),
        totalActividades: n(activityCounts.total),
        completadas: n(activityCounts.completadas),
        enProceso: n(activityCounts.en_proceso),
        pendientes: n(activityCounts.pendientes),
        suspendidas: n(activityCounts.suspendidas),
        atrasadas: n(activityCounts.atrasadas),
        proximas: upcoming,
        vencidas: expiringSoon,
      },
      graficos: {
        presupuestoVsReal: [
          { categoria: 'Materiales', presupuesto: finance.presupuestoMateriales, ejecutado: finance.materialesComprometidos },
          { categoria: 'Mano de obra', presupuesto: finance.presupuestoManoObra, ejecutado: finance.manoObraComprometida },
          { categoria: 'Otros', presupuesto: finance.presupuestoOtros, ejecutado: finance.otrosGastos },
        ],
        gastosCategoria: byCategory.map((row) => ({ categoria: row.categoria, total: n(row.total) })),
        avanceEtapas: stageProgress.map((row) => ({
          id: row.id,
          codigo: row.codigo,
          nombre: row.nombre,
          porcentaje: n(row.porcentaje),
          totalActividades: n(row.total_actividades),
          completadas: n(row.completadas),
        })),
        gastosMes: byMonth.map((row) => ({ mes: row.mes, total: n(row.total) })),
      },
      actualizadoEn: new Date().toISOString(),
    });
  }),
);

dashboardRouter.get(
  '/proyectos/:id/cronograma',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await requireProject(projectId);
    const today = todayInTimeZone(env.APP_TIMEZONE);
    const stages = await many(
      pool,
      `SELECT e.id, e.codigo, e.nombre, e.descripcion, e.orden, e.activa,
         MIN(a.fecha_inicio) AS fecha_inicio, MAX(a.fecha_fin) AS fecha_fin
       FROM etapas e
       LEFT JOIN actividades a ON a.etapa_id = e.id AND a.eliminada_en IS NULL
       WHERE e.proyecto_id = ? AND e.eliminada_en IS NULL
       GROUP BY e.id ORDER BY e.orden, e.codigo, e.id`,
      [projectId],
    );
    const activities = await many(
      pool,
      `SELECT a.id, a.etapa_id, a.codigo, a.nombre, a.fecha_inicio, a.fecha_fin,
         a.duracion_planificada_dias, (DATEDIFF(a.fecha_fin, a.fecha_inicio) + 1) AS duracion_calendario_dias,
         a.estado, a.porcentaje_avance, a.activa, a.orden,
         e.codigo AS etapa_codigo, e.nombre AS etapa_nombre
       FROM actividades a JOIN etapas e ON e.id = a.etapa_id
       WHERE e.proyecto_id = ? AND e.eliminada_en IS NULL AND a.eliminada_en IS NULL
       ORDER BY e.orden, e.codigo, a.orden, a.codigo, a.id`,
      [projectId],
    );
    return ok(res, {
      proyecto: project,
      fechaCorte: today,
      etapas: stages,
      actividades: activities.map((activity) => ({
        ...activity,
        atrasada:
          activity.fecha_fin != null &&
          activity.fecha_fin < today &&
          activity.estado !== 'completada' &&
          Boolean(activity.activa),
        no_iniciada:
          activity.fecha_inicio != null &&
          activity.fecha_inicio > today &&
          Number(activity.porcentaje_avance) === 0,
      })),
    });
  }),
);
