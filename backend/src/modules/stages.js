import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import {
  ApiError,
  asyncRoute,
  booleanFlag,
  ok,
  optionalText,
  parseBody,
  parseId,
  trimmed,
} from '../lib/http.js';
import { one, many } from '../lib/db-helpers.js';
import { writeAudit } from '../lib/audit.js';

export const stagesRouter = Router();

const stageSchema = z.object({
  codigo: trimmed(20, 'El código'),
  nombre: trimmed(160, 'El nombre'),
  descripcion: optionalText(5000, 'La descripción'),
  orden: z.coerce.number().int().min(0).max(9999).optional(),
  activa: booleanFlag.optional(),
});

async function getStage(id) {
  const stage = await one(
    pool,
    `SELECT e.*, p.id AS proyecto_id_real
     FROM etapas e JOIN proyectos p ON p.id = e.proyecto_id
     WHERE e.id = ? AND e.eliminada_en IS NULL`,
    [id],
  );
  if (!stage) throw new ApiError(404, 'Etapa no encontrada.', 'NO_ENCONTRADO');
  return stage;
}

stagesRouter.get(
  '/proyectos/:id/etapas',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');

    const stages = await many(
      pool,
      `SELECT e.*,
        COUNT(a.id) AS total_actividades,
        COALESCE(SUM(a.estado = 'completada'), 0) AS completadas,
        MIN(a.fecha_inicio) AS fecha_inicio,
        MAX(a.fecha_fin) AS fecha_fin,
        COALESCE(ROUND(MAX(bm.materiales), 2), 0) AS presupuesto_materiales,
        COALESCE(ROUND(MAX(bl.mano_obra), 2), 0) AS presupuesto_mano_obra,
        COALESCE(ROUND(COALESCE(MAX(bm.materiales), 0) + COALESCE(MAX(bl.mano_obra), 0), 2), 0) AS presupuesto_total
       FROM etapas e
       LEFT JOIN actividades a ON a.etapa_id = e.id AND a.eliminada_en IS NULL
       LEFT JOIN (
         SELECT a2.etapa_id,
           SUM(am.cantidad_presupuestada * am.precio_unitario_presupuestado) AS materiales
         FROM actividades a2
         JOIN actividad_materiales am ON am.actividad_id = a2.id
         WHERE a2.eliminada_en IS NULL
         GROUP BY a2.etapa_id
       ) bm ON bm.etapa_id = e.id
       LEFT JOIN (
         SELECT a2.etapa_id, SUM(mo.valor_presupuestado) AS mano_obra
         FROM actividades a2
         JOIN mano_obra mo ON mo.actividad_id = a2.id
         WHERE a2.eliminada_en IS NULL
         GROUP BY a2.etapa_id
       ) bl ON bl.etapa_id = e.id
       WHERE e.proyecto_id = ? AND e.eliminada_en IS NULL
       GROUP BY e.id
       ORDER BY e.orden, e.codigo, e.id`,
      [projectId],
    );
    return ok(res, stages);
  }),
);

stagesRouter.post(
  '/proyectos/:id/etapas',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
    const data = parseBody(stageSchema, req.body);

    const stage = await withTransaction(async (connection) => {
      const duplicate = await one(
        connection,
        'SELECT id FROM etapas WHERE proyecto_id = ? AND codigo = ? LIMIT 1',
        [projectId, data.codigo],
      );
      if (duplicate) {
        throw new ApiError(409, 'Ya existe una etapa con ese código en el proyecto.', 'CODIGO_DUPLICADO');
      }
      let orden = data.orden;
      if (orden === undefined) {
        const max = await one(
          connection,
          'SELECT COALESCE(MAX(orden), 0) + 1 AS siguiente FROM etapas WHERE proyecto_id = ?',
          [projectId],
        );
        orden = Number(max.siguiente);
      }
      const [result] = await connection.query(
        `INSERT INTO etapas (proyecto_id, codigo, nombre, descripcion, orden, activa, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          projectId,
          data.codigo,
          data.nombre,
          data.descripcion,
          orden,
          data.activa ?? true,
          req.user.id,
          req.user.id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: projectId,
        entidad: 'etapa',
        entidadId: result.insertId,
        accion: 'crear',
        descripcion: `Etapa creada: ${data.codigo} ${data.nombre}`,
        despues: { ...data, orden },
        usuarioId: req.user.id,
      });
      return one(connection, 'SELECT * FROM etapas WHERE id = ?', [result.insertId]);
    });
    return ok(res, stage, 201);
  }),
);

stagesRouter.patch(
  '/etapas/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'etapa');
    const before = await getStage(id);
    const data = parseBody(stageSchema.partial(), req.body);
    const merged = { ...before, ...data };

    const stage = await withTransaction(async (connection) => {
      if (data.codigo && data.codigo !== before.codigo) {
        const duplicate = await one(
          connection,
          'SELECT id FROM etapas WHERE proyecto_id = ? AND codigo = ? AND id <> ? LIMIT 1',
          [before.proyecto_id, data.codigo, id],
        );
        if (duplicate) {
          throw new ApiError(409, 'Ya existe una etapa con ese código en el proyecto.', 'CODIGO_DUPLICADO');
        }
      }
      await connection.query(
        `UPDATE etapas SET codigo = ?, nombre = ?, descripcion = ?, orden = ?, activa = ?, updated_by = ?
         WHERE id = ?`,
        [merged.codigo, merged.nombre, merged.descripcion, merged.orden, merged.activa, req.user.id, id],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'etapa',
        entidadId: id,
        accion: 'actualizar',
        descripcion: `Etapa actualizada: ${before.codigo} ${before.nombre}`,
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
      return one(connection, 'SELECT * FROM etapas WHERE id = ?', [id]);
    });
    return ok(res, stage);
  }),
);

stagesRouter.delete(
  '/etapas/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'etapa');
    const before = await getStage(id);
    const counts = await one(
      pool,
      `SELECT COUNT(*) AS actividades FROM actividades WHERE etapa_id = ? AND eliminada_en IS NULL`,
      [id],
    );
    if (Number(counts.actividades) > 0) {
      throw new ApiError(
        409,
        'La etapa contiene actividades. Reasígnalas o elimínalas primero; no se borra nada en cascada.',
        'ETAPA_CON_ACTIVIDADES',
      );
    }
    await withTransaction(async (connection) => {
      await connection.query('UPDATE etapas SET eliminada_en = CURRENT_TIMESTAMP(6), activa = 0, updated_by = ? WHERE id = ?', [
        req.user.id,
        id,
      ]);
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'etapa',
        entidadId: id,
        accion: 'eliminar',
        descripcion: `Etapa archivada: ${before.codigo} ${before.nombre}`,
        antes: before,
        usuarioId: req.user.id,
      });
    });
    return ok(res, { archivada: true });
  }),
);
