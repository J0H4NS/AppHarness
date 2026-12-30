import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';
import {
  ApiError,
  asyncRoute,
  optionalIsoDate,
  ok,
  parseBody,
  parseId,
  trimmed,
  optionalText,
} from '../lib/http.js';
import { one, many } from '../lib/db-helpers.js';
import { writeAudit } from '../lib/audit.js';

export const projectsRouter = Router();

const projectSchema = z.object({
  nombre: trimmed(150, 'El nombre'),
  descripcion: optionalText(5000, 'La descripción'),
  ubicacion: optionalText(255, 'La ubicación'),
  fechaInicio: optionalIsoDate,
  fechaFinEstimada: optionalIsoDate,
});

async function findProject(id) {
  const project = await one(pool, 'SELECT * FROM proyectos WHERE id = ?', [id]);
  if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
  return project;
}

projectsRouter.get(
  '/proyectos',
  asyncRoute(async (_req, res) => {
    const projects = await many(
      pool,
      `SELECT p.*,
        (SELECT COUNT(*) FROM etapas e WHERE e.proyecto_id = p.id AND e.eliminada_en IS NULL) AS total_etapas,
        (SELECT COUNT(*) FROM actividades a JOIN etapas e ON e.id = a.etapa_id
          WHERE e.proyecto_id = p.id AND a.eliminada_en IS NULL) AS total_actividades
       FROM proyectos p ORDER BY p.activo DESC, p.id`,
    );
    return ok(res, projects);
  }),
);

projectsRouter.post(
  '/proyectos',
  asyncRoute(async (req, res) => {
    const data = parseBody(projectSchema, req.body);
    if (data.fechaInicio && data.fechaFinEstimada && data.fechaFinEstimada < data.fechaInicio) {
      throw new ApiError(400, 'La fecha fin no puede ser anterior a la fecha de inicio.', 'FECHAS_INVALIDAS');
    }

    const project = await withTransaction(async (connection) => {
      const [result] = await connection.query(
        `INSERT INTO proyectos
          (nombre, descripcion, ubicacion, moneda, fecha_inicio, fecha_fin_estimada, created_by, updated_by)
         VALUES (?, ?, ?, 'COP', ?, ?, ?, ?)`,
        [
          data.nombre,
          data.descripcion,
          data.ubicacion,
          data.fechaInicio,
          data.fechaFinEstimada,
          req.user.id,
          req.user.id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: result.insertId,
        entidad: 'proyecto',
        entidadId: result.insertId,
        accion: 'crear',
        descripcion: `Proyecto creado: ${data.nombre}`,
        despues: data,
        usuarioId: req.user.id,
      });
      return one(connection, 'SELECT * FROM proyectos WHERE id = ?', [result.insertId]);
    });
    return ok(res, project, 201);
  }),
);

projectsRouter.get(
  '/proyectos/:id',
  asyncRoute(async (req, res) => {
    return ok(res, await findProject(parseId(req.params.id, 'proyecto')));
  }),
);

projectsRouter.patch(
  '/proyectos/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'proyecto');
    const before = await findProject(id);
    const data = parseBody(projectSchema.partial(), req.body);
    const merged = { ...before, ...data };
    if (merged.fechaInicio && merged.fechaFinEstimada && merged.fechaFinEstimada < merged.fechaInicio) {
      throw new ApiError(400, 'La fecha fin no puede ser anterior a la fecha de inicio.', 'FECHAS_INVALIDAS');
    }

    const updated = await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE proyectos SET nombre = ?, descripcion = ?, ubicacion = ?,
          fecha_inicio = ?, fecha_fin_estimada = ?, updated_by = ? WHERE id = ?`,
        [
          merged.nombre,
          merged.descripcion,
          merged.ubicacion,
          merged.fechaInicio,
          merged.fechaFinEstimada,
          req.user.id,
          id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: id,
        entidad: 'proyecto',
        entidadId: id,
        accion: 'actualizar',
        descripcion: 'Actualización del proyecto',
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
      return one(connection, 'SELECT * FROM proyectos WHERE id = ?', [id]);
    });
    return ok(res, updated);
  }),
);
