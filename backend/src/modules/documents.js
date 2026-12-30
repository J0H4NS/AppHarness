import { Router } from 'express';
import { createHash } from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import { pool, withTransaction } from '../db/pool.js';
import { ApiError, asyncRoute, ok, optionalId, optionalText, parseId, schemaError } from '../lib/http.js';
import { one } from '../lib/db-helpers.js';
import { writeAudit } from '../lib/audit.js';

export const documentsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 8 },
});

const uploadFieldsSchema = z.object({
  proyectoId: z.coerce.number().int().positive(),
  actividadId: optionalId,
  gastoId: optionalId,
  compraMaterialId: optionalId,
  descripcion: optionalText(255, 'La descripción'),
});

function detectFileType(buffer) {
  if (!buffer || buffer.length < 4) return null;
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return { mime: 'application/pdf', extension: 'pdf' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', extension: 'jpg' };
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { mime: 'image/png', extension: 'png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', extension: 'webp' };
  }
  return null;
}

documentsRouter.post(
  '/documentos',
  upload.single('archivo'),
  asyncRoute(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Selecciona un archivo para adjuntar.', 'ARCHIVO_REQUERIDO');
    const parsedFields = uploadFieldsSchema.safeParse(req.body);
    if (!parsedFields.success) throw schemaError(parsedFields.error);
    const fields = parsedFields.data;
    const origins = [fields.actividadId, fields.gastoId, fields.compraMaterialId].filter(Boolean);
    if (origins.length !== 1) {
      throw new ApiError(400, 'El documento debe estar vinculado a una actividad, un gasto o una compra.', 'ORIGEN_INVALIDO');
    }
    const detected = detectFileType(req.file.buffer);
    if (!detected) {
      throw new ApiError(400, 'Solo se admiten imágenes JPG, PNG, WebP o documentos PDF válidos.', 'TIPO_ARCHIVO_INVALIDO');
    }

    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [fields.proyectoId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');

    let relation = null;
    if (fields.actividadId) {
      relation = await one(
        pool,
        `SELECT a.id, e.proyecto_id AS proyecto FROM actividades a JOIN etapas e ON e.id = a.etapa_id WHERE a.id = ?`,
        [fields.actividadId],
      );
    } else if (fields.gastoId) {
      relation = await one(pool, 'SELECT id, proyecto_id AS proyecto FROM gastos WHERE id = ?', [fields.gastoId]);
    } else {
      relation = await one(
        pool,
        `SELECT c.id, e.proyecto_id AS proyecto FROM compras_materiales c
         JOIN actividad_materiales am ON am.id = c.actividad_material_id
         JOIN actividades a ON a.id = am.actividad_id JOIN etapas e ON e.id = a.etapa_id
         WHERE c.id = ?`,
        [fields.compraMaterialId],
      );
    }
    if (!relation) throw new ApiError(400, 'El registro relacionado no existe.', 'RELACION_INVALIDA');
    if (Number(relation.proyecto) !== fields.proyectoId) {
      throw new ApiError(400, 'El registro relacionado no pertenece al proyecto.', 'PROYECTO_INVALIDO');
    }

    const hash = createHash('sha256').update(req.file.buffer).digest('hex');
    const originalName =
      String(req.file.originalname || `archivo.${detected.extension}`)
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/^.*[\\/]/, '')
        .slice(0, 255) || `archivo.${detected.extension}`;
    const documentId = await withTransaction(async (connection) => {
      const [result] = await connection.query(
        `INSERT INTO documentos
          (proyecto_id, actividad_id, gasto_id, compra_material_id, nombre_original, mime_type,
           tamano_bytes, hash_sha256, descripcion, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          fields.proyectoId,
          fields.actividadId,
          fields.gastoId,
          fields.compraMaterialId,
          originalName,
          detected.mime,
          req.file.size,
          hash,
          fields.descripcion,
          req.user.id,
        ],
      );
      await connection.query(
        'INSERT INTO documento_archivos (documento_id, contenido) VALUES (?, ?)',
        [result.insertId, req.file.buffer],
      );
      await writeAudit(connection, {
        proyectoId: fields.proyectoId,
        entidad: 'documento',
        entidadId: result.insertId,
        accion: 'cargar',
        descripcion: `Soporte cargado: ${originalName.slice(0, 120)}`,
        despues: {
          nombre_original: originalName,
          mime_type: detected.mime,
          tamano_bytes: req.file.size,
          hash_sha256: hash,
          actividad_id: fields.actividadId,
          gasto_id: fields.gastoId,
          compra_material_id: fields.compraMaterialId,
        },
        usuarioId: req.user.id,
      });
      return result.insertId;
    });

    return ok(
      res,
      {
        id: documentId,
        nombre_original: originalName,
        mime_type: detected.mime,
        tamano_bytes: req.file.size,
      },
      201,
    );
  }),
);

documentsRouter.get(
  '/documentos/:id/archivo',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'documento');
    const document = await one(
      pool,
      `SELECT d.nombre_original, d.mime_type, a.contenido
       FROM documentos d JOIN documento_archivos a ON a.documento_id = d.id WHERE d.id = ?`,
      [id],
    );
    if (!document) throw new ApiError(404, 'Documento no encontrado.', 'NO_ENCONTRADO');
    res.setHeader('Content-Type', document.mime_type);
    res.setHeader('Content-Length', String(document.contenido.length));
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(document.nombre_original)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(document.contenido);
  }),
);
