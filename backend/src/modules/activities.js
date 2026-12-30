import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import {
  ApiError,
  asyncRoute,
  booleanFlag,
  calendarDays,
  ok,
  optionalIsoDate,
  optionalText,
  parseBody,
  parseId,
  percentage,
  trimmed,
} from '../lib/http.js';
import { one, many } from '../lib/db-helpers.js';
import { writeAudit } from '../lib/audit.js';

export const activitiesRouter = Router();

const ESTADOS = ['pendiente', 'en_proceso', 'completada', 'suspendida'];

const plannedDuration = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? (value === undefined ? undefined : null) : value),
  z
    .union([
      z.coerce.number().int('La duración debe ser un número entero.').min(1).max(99999),
      z.null(),
    ])
    .optional(),
);

const activitySchema = z.object({
  codigo: trimmed(20, 'El código'),
  nombre: trimmed(180, 'El nombre'),
  descripcion: optionalText(5000, 'La descripción'),
  fechaInicio: optionalIsoDate,
  fechaFin: optionalIsoDate,
  duracionPlanificadaDias: plannedDuration,
  estado: z.enum(ESTADOS).optional(),
  porcentajeAvance: percentage.optional(),
  observaciones: optionalText(5000, 'Las observaciones'),
  activa: booleanFlag.optional(),
  orden: z.coerce.number().int().min(0).max(99999).optional(),
  notaAvance: optionalText(500, 'La nota de avance'),
});

const SUMMARY_SUBQUERIES = `
  (SELECT ROUND(COALESCE(SUM(am.cantidad_presupuestada * am.precio_unitario_presupuestado), 0), 2)
     FROM actividad_materiales am WHERE am.actividad_id = a.id) AS presupuesto_materiales,
  (SELECT ROUND(COALESCE(SUM(c.cantidad * c.precio_unitario), 0), 2)
     FROM compras_materiales c
     JOIN actividad_materiales am ON am.id = c.actividad_material_id
     WHERE am.actividad_id = a.id AND c.anulada_en IS NULL) AS costo_materiales,
  (SELECT COALESCE(SUM(g.valor), 0) FROM gastos g
     WHERE g.actividad_id = a.id AND g.origen = 'compra_material' AND g.anulado_en IS NULL) AS pagado_materiales,
  (SELECT COALESCE(SUM(mo.valor_presupuestado), 0) FROM mano_obra mo WHERE mo.actividad_id = a.id) AS presupuesto_mano_obra,
  (SELECT COALESCE(SUM(mo.valor_comprometido), 0) FROM mano_obra mo WHERE mo.actividad_id = a.id) AS costo_mano_obra,
  (SELECT COALESCE(SUM(g.valor), 0) FROM gastos g
     WHERE g.actividad_id = a.id AND g.origen = 'pago_mano_obra' AND g.anulado_en IS NULL) AS pagado_mano_obra,
  (SELECT COALESCE(SUM(g.valor), 0) FROM gastos g
     WHERE g.actividad_id = a.id AND g.origen = 'manual' AND g.anulado_en IS NULL) AS otros_gastos,
  (DATEDIFF(a.fecha_fin, a.fecha_inicio) + 1) AS duracion_calendario_dias
`;

const ACTIVITY_SELECT = `
  SELECT a.*, e.codigo AS etapa_codigo, e.nombre AS etapa_nombre, e.proyecto_id, e.activa AS etapa_activa,
    ${SUMMARY_SUBQUERIES}
  FROM actividades a
  JOIN etapas e ON e.id = a.etapa_id
`;

function normalizeProgress(estado, porcentaje) {
  let nextState = estado;
  let nextPercentage = Number(porcentaje);

  if (nextPercentage >= 100) {
    nextPercentage = 100;
    nextState = 'completada';
  } else if (nextState === 'completada') {
    nextPercentage = 100;
  } else if (nextState === 'pendiente' && nextPercentage > 0) {
    nextState = 'en_proceso';
  }

  return { estado: nextState, porcentajeAvance: nextPercentage.toFixed(2) };
}

const basicSelect = `
  SELECT a.*, e.codigo AS etapa_codigo, e.nombre AS etapa_nombre, e.proyecto_id,
    (DATEDIFF(a.fecha_fin, a.fecha_inicio) + 1) AS duracion_calendario_dias
  FROM actividades a JOIN etapas e ON e.id = a.etapa_id
`;

async function getActivity(id, { includeDeleted = false } = {}) {
  const activity = await one(
    pool,
    `${ACTIVITY_SELECT} WHERE a.id = ? ${includeDeleted ? '' : 'AND a.eliminada_en IS NULL'}`,
    [id],
  );
  if (!activity) throw new ApiError(404, 'Actividad no encontrada.', 'NO_ENCONTRADO');
  return activity;
}

async function getActivityBasic(id, db = pool) {
  const activity = await one(db, `${basicSelect} WHERE a.id = ?`, [id]);
  if (!activity) throw new ApiError(404, 'Actividad no encontrada.', 'NO_ENCONTRADO');
  return activity;
}

function activitySnapshot(row) {
  return {
    etapa_id: row.etapa_id,
    codigo: row.codigo,
    nombre: row.nombre,
    descripcion: row.descripcion,
    fecha_inicio: row.fecha_inicio,
    fecha_fin: row.fecha_fin,
    duracion_planificada_dias: row.duracion_planificada_dias,
    estado: row.estado,
    porcentaje_avance: String(row.porcentaje_avance),
    observaciones: row.observaciones,
    activa: Boolean(row.activa),
  };
}

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value ?? null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

async function loadMaterialsCorrect(activityId, db = pool) {
  return many(
    db,
    `SELECT am.*, m.nombre AS material_nombre, m.descripcion AS material_descripcion,
       m.unidad_medida,
       ROUND(am.cantidad_presupuestada * am.precio_unitario_presupuestado, 2) AS valor_presupuestado,
       COALESCE(c.cantidad_comprada, 0) AS cantidad_comprada,
       COALESCE(c.valor_real, 0) AS valor_real,
       COALESCE(p.pagado, 0) AS pagado,
       ROUND(COALESCE(c.valor_real, 0) - (am.cantidad_presupuestada * am.precio_unitario_presupuestado), 2) AS diferencia,
       ROUND(COALESCE(c.valor_real, 0) - COALESCE(p.pagado, 0), 2) AS por_pagar
     FROM actividad_materiales am
     JOIN materiales m ON m.id = am.material_id
     LEFT JOIN (
       SELECT c.actividad_material_id,
         SUM(c.cantidad) AS cantidad_comprada,
         ROUND(SUM(c.cantidad * c.precio_unitario), 2) AS valor_real
       FROM compras_materiales c
       WHERE c.anulada_en IS NULL
       GROUP BY c.actividad_material_id
     ) c ON c.actividad_material_id = am.id
     LEFT JOIN (
       SELECT c.actividad_material_id, SUM(g.valor) AS pagado
       FROM gastos g
       JOIN compras_materiales c ON c.id = g.compra_material_id
       WHERE g.origen = 'compra_material' AND g.anulado_en IS NULL AND c.anulada_en IS NULL
       GROUP BY c.actividad_material_id
     ) p ON p.actividad_material_id = am.id
     WHERE am.actividad_id = ?
     ORDER BY m.nombre, am.id`,
    [activityId],
  );
}

async function loadLabor(activityId, db = pool) {
  const rows = await many(
    db,
    `SELECT mo.*,
       COALESCE(p.pagado, 0) AS pagado,
       ROUND(mo.valor_comprometido - COALESCE(p.pagado, 0), 2) AS saldo_pendiente,
       ROUND(mo.valor_comprometido - mo.valor_presupuestado, 2) AS diferencia_presupuesto,
       CASE
         WHEN COALESCE(p.pagado, 0) <= 0 THEN 'pendiente'
         WHEN COALESCE(p.pagado, 0) < mo.valor_comprometido THEN 'parcial'
         ELSE 'pagado'
       END AS estado_pago
     FROM mano_obra mo
     LEFT JOIN (
       SELECT pmo.mano_obra_id, SUM(g.valor) AS pagado
       FROM pagos_mano_obra pmo JOIN gastos g ON g.id = pmo.gasto_id
       WHERE g.anulado_en IS NULL
       GROUP BY pmo.mano_obra_id
     ) p ON p.mano_obra_id = mo.id
     WHERE mo.actividad_id = ?
     ORDER BY mo.id`,
    [activityId],
  );

  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(', ');
  const payments = await many(
    db,
    `SELECT pmo.id, pmo.mano_obra_id, pmo.gasto_id, pmo.observaciones,
       g.valor, g.fecha, g.metodo_pago, g.numero_comprobante, g.anulado_en, g.anulado_en AS anulado
     FROM pagos_mano_obra pmo JOIN gastos g ON g.id = pmo.gasto_id
     WHERE pmo.mano_obra_id IN (${placeholders})
     ORDER BY g.fecha DESC, pmo.id DESC`,
    ids,
  );
  return rows.map((row) => ({
    ...row,
    pagos: payments.filter((payment) => payment.mano_obra_id === row.id),
  }));
}

async function loadHistory(activityId, db = pool) {
  const avances = await many(
    db,
    `SELECT h.*, u.nombre AS usuario_nombre
     FROM historial_avances h LEFT JOIN usuarios u ON u.id = h.usuario_id
     WHERE h.actividad_id = ? ORDER BY h.fecha DESC, h.id DESC`,
    [activityId],
  );
  const cambios = await many(
    db,
    `SELECT al.id, al.entidad, al.entidad_id, al.accion, al.descripcion,
       al.datos_antes, al.datos_despues, al.fecha, u.nombre AS usuario_nombre
     FROM auditoria al LEFT JOIN usuarios u ON u.id = al.usuario_id
     WHERE al.entidad = 'actividad' AND al.entidad_id = ?
     ORDER BY al.fecha DESC, al.id DESC LIMIT 100`,
    [activityId],
  );
  return {
    avances,
    cambios: cambios.map((cambio) => ({
      ...cambio,
      datos_antes: parseMaybeJson(cambio.datos_antes),
      datos_despues: parseMaybeJson(cambio.datos_despues),
    })),
  };
}

activitiesRouter.get(
  '/proyectos/:id/actividades',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');

    const filters = [];
    const params = [];
    if (req.query.incluirEliminadas !== 'true') filters.push('a.eliminada_en IS NULL');
    if (req.query.estado) {
      if (!ESTADOS.includes(req.query.estado)) throw new ApiError(400, 'Estado no válido.', 'FILTRO_INVALIDO');
      filters.push('a.estado = ?');
      params.push(req.query.estado);
    }
    if (req.query.activa === 'true' || req.query.activa === 'false') {
      filters.push('a.activa = ?');
      params.push(req.query.activa === 'true' ? 1 : 0);
    }
    if (req.query.etapaId) {
      filters.push('a.etapa_id = ?');
      params.push(parseId(req.query.etapaId, 'etapa'));
    }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      filters.push('(a.nombre LIKE ? OR a.codigo LIKE ? OR e.nombre LIKE ?)');
      params.push(`%${req.query.q.trim()}%`, `%${req.query.q.trim()}%`);
      params.push(`%${req.query.q.trim()}%`);
    }

    const where = ['e.proyecto_id = ?', ...filters];
    const allParams = [projectId, ...params];
    const activities = await many(
      pool,
      `${ACTIVITY_SELECT} WHERE ${where.join(' AND ')} ORDER BY e.orden, e.codigo, a.orden, a.codigo, a.id`,
      allParams,
    );
    return ok(res, activities);
  }),
);

activitiesRouter.post(
  '/etapas/:id/actividades',
  asyncRoute(async (req, res) => {
    const stageId = parseId(req.params.id, 'etapa');
    const stage = await one(
      pool,
      `SELECT e.*, p.id AS proyecto_id FROM etapas e JOIN proyectos p ON p.id = e.proyecto_id
       WHERE e.id = ? AND e.eliminada_en IS NULL`,
      [stageId],
    );
    if (!stage) throw new ApiError(404, 'Etapa no encontrada.', 'NO_ENCONTRADO');
    if (!stage.activa) throw new ApiError(409, 'La etapa está inactiva. Actívala para agregar actividades.', 'ETAPA_INACTIVA');

    const data = parseBody(activitySchema, req.body);
    if (data.fechaInicio && data.fechaFin && data.fechaFin < data.fechaInicio) {
      throw new ApiError(400, 'La fecha de finalización no puede ser anterior a la fecha de inicio.', 'FECHAS_INVALIDAS');
    }
    const duration =
      data.duracionPlanificadaDias !== undefined
        ? data.duracionPlanificadaDias
        : calendarDays(data.fechaInicio, data.fechaFin);
    const progress = normalizeProgress(
      data.estado ?? 'pendiente',
      data.porcentajeAvance ?? 0,
    );

    const activityId = await withTransaction(async (connection) => {
      const duplicate = await one(
        connection,
        'SELECT id FROM actividades WHERE etapa_id = ? AND codigo = ? LIMIT 1',
        [stageId, data.codigo],
      );
      if (duplicate) throw new ApiError(409, 'Ya existe una actividad con ese código en la etapa.', 'CODIGO_DUPLICADO');

      let orden = data.orden;
      if (orden === undefined) {
        const max = await one(
          connection,
          'SELECT COALESCE(MAX(orden), 0) + 1 AS siguiente FROM actividades WHERE etapa_id = ?',
          [stageId],
        );
        orden = Number(max.siguiente);
      }

      const [result] = await connection.query(
        `INSERT INTO actividades
          (etapa_id, codigo, nombre, descripcion, fecha_inicio, fecha_fin, duracion_planificada_dias,
           estado, porcentaje_avance, observaciones, orden, activa, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          stageId,
          data.codigo,
          data.nombre,
          data.descripcion,
          data.fechaInicio,
          data.fechaFin,
          duration,
          progress.estado,
          progress.porcentajeAvance,
          data.observaciones,
          orden,
          data.activa ?? true,
          req.user.id,
          req.user.id,
        ],
      );
      const created = await getActivityBasic(result.insertId, connection);
      await writeAudit(connection, {
        proyectoId: stage.proyecto_id,
        entidad: 'actividad',
        entidadId: result.insertId,
        accion: 'crear',
        descripcion: `Actividad creada: ${data.codigo} ${data.nombre}`,
        despues: activitySnapshot(created),
        usuarioId: req.user.id,
      });
      if (progress.estado !== 'pendiente' || Number(progress.porcentajeAvance) > 0) {
        await connection.query(
          `INSERT INTO historial_avances
            (actividad_id, porcentaje_anterior, porcentaje_nuevo, estado_anterior, estado_nuevo, observacion, usuario_id)
           VALUES (?, 0, ?, 'pendiente', ?, ?, ?)`,
          [
            result.insertId,
            progress.porcentajeAvance,
            progress.estado,
            data.notaAvance || 'Creación de la actividad',
            req.user.id,
          ],
        );
      }
      return result.insertId;
    });

    return ok(res, await getActivity(activityId), 201);
  }),
);

activitiesRouter.get(
  '/actividades/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'actividad');
    const activity = await getActivity(id);
    const [materiales, manoObra, historial] = await Promise.all([
      loadMaterialsCorrect(id),
      loadLabor(id),
      loadHistory(id),
    ]);
    const documentos = await many(
      pool,
      `SELECT d.id, d.nombre_original, d.mime_type, d.tamano_bytes, d.descripcion, d.created_at
       FROM documentos d WHERE d.actividad_id = ? ORDER BY d.created_at DESC`,
      [id],
    );
    return ok(res, { actividad: activity, materiales, mano_obra: manoObra, historial, documentos });
  }),
);

activitiesRouter.patch(
  '/actividades/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'actividad');
    const before = await getActivityBasic(id);
    if (before.eliminada_en) throw new ApiError(409, 'La actividad está eliminada.', 'ACTIVIDAD_ELIMINADA');
    const data = parseBody(activitySchema.partial(), req.body);

    const inicio = data.fechaInicio !== undefined ? data.fechaInicio : before.fecha_inicio;
    const fin = data.fechaFin !== undefined ? data.fechaFin : before.fecha_fin;
    if (inicio && fin && fin < inicio) {
      throw new ApiError(400, 'La fecha de finalización no puede ser anterior a la fecha de inicio.', 'FECHAS_INVALIDAS');
    }

    const progress = normalizeProgress(
      data.estado ?? before.estado,
      data.porcentajeAvance ?? before.porcentaje_avance,
    );
    const merged = {
      codigo: data.codigo ?? before.codigo,
      nombre: data.nombre ?? before.nombre,
      descripcion: data.descripcion !== undefined ? data.descripcion : before.descripcion,
      fecha_inicio: inicio,
      fecha_fin: fin,
      duracion_planificada_dias:
        data.duracionPlanificadaDias !== undefined
          ? data.duracionPlanificadaDias
          : before.duracion_planificada_dias,
      estado: progress.estado,
      porcentaje_avance: progress.porcentajeAvance,
      observaciones: data.observaciones !== undefined ? data.observaciones : before.observaciones,
      activa: data.activa !== undefined ? data.activa : Boolean(before.activa),
      orden: data.orden ?? before.orden,
    };

    await withTransaction(async (connection) => {
      if (merged.codigo !== before.codigo) {
        const duplicate = await one(
          connection,
          'SELECT id FROM actividades WHERE etapa_id = ? AND codigo = ? AND id <> ? LIMIT 1',
          [before.etapa_id, merged.codigo, id],
        );
        if (duplicate) throw new ApiError(409, 'Ya existe una actividad con ese código en la etapa.', 'CODIGO_DUPLICADO');
      }

      await connection.query(
        `UPDATE actividades SET codigo = ?, nombre = ?, descripcion = ?, fecha_inicio = ?, fecha_fin = ?,
          duracion_planificada_dias = ?, estado = ?, porcentaje_avance = ?, observaciones = ?,
          activa = ?, orden = ?, updated_by = ? WHERE id = ?`,
        [
          merged.codigo,
          merged.nombre,
          merged.descripcion,
          merged.fecha_inicio,
          merged.fecha_fin,
          merged.duracion_planificada_dias,
          merged.estado,
          merged.porcentaje_avance,
          merged.observaciones,
          merged.activa ? 1 : 0,
          merged.orden,
          req.user.id,
          id,
        ],
      );

      const progressChanged =
        Number(before.porcentaje_avance) !== Number(progress.porcentajeAvance) ||
        before.estado !== progress.estado;
      const after = await getActivityBasic(id, connection);

      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'actividad',
        entidadId: id,
        accion: progressChanged ? 'actualizar_avance' : 'actualizar',
        descripcion: progressChanged
          ? `Avance actualizado: ${before.codigo} ${before.nombre}`
          : `Actividad actualizada: ${merged.codigo} ${merged.nombre}`,
        antes: activitySnapshot(before),
        despues: activitySnapshot(after),
        usuarioId: req.user.id,
      });

      if (progressChanged) {
        await connection.query(
          `INSERT INTO historial_avances
            (actividad_id, porcentaje_anterior, porcentaje_nuevo, estado_anterior, estado_nuevo, observacion, usuario_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            before.porcentaje_avance,
            progress.porcentajeAvance,
            before.estado,
            progress.estado,
            data.notaAvance || (data.observaciones !== undefined ? data.observaciones : null),
            req.user.id,
          ],
        );
      }
    });

    return ok(res, await getActivity(id));
  }),
);

activitiesRouter.delete(
  '/actividades/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'actividad');
    const before = await getActivityBasic(id);
    if (before.eliminada_en) throw new ApiError(409, 'La actividad ya estaba eliminada.', 'ACTIVIDAD_ELIMINADA');

    const impact = await one(
      pool,
      `SELECT
        (SELECT COUNT(*) FROM actividad_materiales WHERE actividad_id = ?) AS lineas_materiales,
        (SELECT COUNT(*) FROM compras_materiales c JOIN actividad_materiales am ON am.id = c.actividad_material_id
          WHERE am.actividad_id = ? AND c.anulada_en IS NULL) AS compras,
        (SELECT COUNT(*) FROM mano_obra WHERE actividad_id = ?) AS registros_mano_obra,
        (SELECT COUNT(*) FROM gastos WHERE actividad_id = ? AND anulado_en IS NULL) AS gastos_pagados`,
      [id, id, id, id],
    );

    await withTransaction(async (connection) => {
      await connection.query(
        'UPDATE actividades SET eliminada_en = CURRENT_TIMESTAMP(6), activa = 0, updated_by = ? WHERE id = ?',
        [req.user.id, id],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'actividad',
        entidadId: id,
        accion: 'eliminar',
        descripcion: `Actividad archivada sin borrar su historial: ${before.codigo} ${before.nombre}`,
        antes: activitySnapshot(before),
        despues: { eliminada: true, impacto_financiero: impact },
        usuarioId: req.user.id,
      });
    });

    return ok(res, { eliminada: true, historial_conservado: true, impacto: impact });
  }),
);

activitiesRouter.get(
  '/actividades/:id/historial',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'actividad');
    await getActivityBasic(id);
    return ok(res, await loadHistory(id));
  }),
);
