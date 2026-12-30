import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import {
  ApiError,
  asyncRoute,
  isoDate,
  money,
  ok,
  optionalId,
  optionalText,
  parseBody,
  parseId,
  positiveMoney,
  trimmed,
} from '../lib/http.js';
import { many, one } from '../lib/db-helpers.js';
import { writeAudit } from '../lib/audit.js';

export const expensesRouter = Router();

const paymentMethods = ['efectivo', 'transferencia', 'tarjeta', 'cheque', 'otro'];
const manualTypes = ['transporte', 'herramienta', 'imprevisto', 'otro'];
const allTypes = ['material', 'mano_obra', 'transporte', 'herramienta', 'imprevisto', 'otro'];
const origins = ['manual', 'compra_material', 'pago_mano_obra'];

const manualExpenseSchema = z.object({
  fecha: isoDate,
  descripcion: trimmed(255, 'La descripción'),
  categoria: trimmed(80, 'La categoría'),
  tipo: z.enum(manualTypes, {
    errorMap: () => ({ message: 'En gastos generales solo se admiten transporte, herramienta, imprevisto u otro.' }),
  }),
  actividadId: optionalId,
  valor: positiveMoney,
  proveedorId: optionalId,
  beneficiario: optionalText(160, 'El proveedor o beneficiario'),
  metodoPago: z.enum(paymentMethods),
  numeroComprobante: optionalText(80, 'El número de comprobante'),
  observaciones: optionalText(5000, 'Las observaciones'),
});

const budgetItemSchema = z.object({
  tipo: z.enum(manualTypes),
  categoria: trimmed(80, 'La categoría'),
  descripcion: trimmed(255, 'La descripción'),
  valorPresupuestado: money,
  observaciones: optionalText(5000, 'Las observaciones'),
  activo: z.boolean().optional(),
});

async function findExpense(id, db = pool) {
  const expense = await one(
    db,
    `SELECT g.*, a.nombre AS actividad_nombre, a.codigo AS actividad_codigo,
       e.nombre AS etapa_nombre, p.nombre AS proveedor_nombre,
       (SELECT d.id FROM documentos d WHERE d.gasto_id = g.id ORDER BY d.id LIMIT 1) AS soporte_id
     FROM gastos g
     LEFT JOIN actividades a ON a.id = g.actividad_id
     LEFT JOIN etapas e ON e.id = a.etapa_id
     LEFT JOIN proveedores p ON p.id = g.proveedor_id
     WHERE g.id = ?`,
    [id],
  );
  if (!expense) throw new ApiError(404, 'Gasto no encontrado.', 'NO_ENCONTRADO');
  return expense;
}

async function validateManualReferences(projectId, { actividadId, proveedorId }, db = pool, { requireActiveSupplier = true } = {}) {
  if (actividadId) {
    const activity = await one(
      db,
      `SELECT a.id, a.eliminada_en FROM actividades a JOIN etapas e ON e.id = a.etapa_id
       WHERE a.id = ? AND e.proyecto_id = ?`,
      [actividadId, projectId],
    );
    if (!activity) throw new ApiError(400, 'La actividad no pertenece al proyecto.', 'ACTIVIDAD_INVALIDA');
    if (activity.eliminada_en) throw new ApiError(409, 'La actividad está eliminada.', 'ACTIVIDAD_ELIMINADA');
  }
  if (proveedorId) {
    const supplier = await one(
      db,
      'SELECT id, activo FROM proveedores WHERE id = ? AND proyecto_id = ?',
      [proveedorId, projectId],
    );
    if (!supplier) throw new ApiError(400, 'El proveedor no pertenece al proyecto.', 'PROVEEDOR_INVALIDO');
    if (requireActiveSupplier && !supplier.activo) {
      throw new ApiError(409, 'El proveedor está inactivo.', 'PROVEEDOR_INACTIVO');
    }
  }
}

expensesRouter.get(
  '/proyectos/:id/gastos',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');

    const filters = ['g.proyecto_id = ?'];
    const params = [projectId];
    const query = req.query;

    if (query.incluirAnulados === 'false') filters.push('g.anulado_en IS NULL');
    if (query.tipo) {
      if (!allTypes.includes(query.tipo)) throw new ApiError(400, 'Tipo de gasto no válido.', 'FILTRO_INVALIDO');
      filters.push('g.tipo = ?');
      params.push(query.tipo);
    }
    if (query.origen) {
      if (!origins.includes(query.origen)) throw new ApiError(400, 'Origen de gasto no válido.', 'FILTRO_INVALIDO');
      filters.push('g.origen = ?');
      params.push(query.origen);
    }
    if (query.actividadId) {
      filters.push('g.actividad_id = ?');
      params.push(parseId(query.actividadId, 'actividad'));
    }
    if (query.categoria) {
      filters.push('g.categoria = ?');
      params.push(String(query.categoria));
    }
    if (query.desde) {
      if (!isoDate.safeParse(query.desde).success) throw new ApiError(400, 'Fecha desde no válida.', 'FILTRO_INVALIDO');
      filters.push('g.fecha >= ?');
      params.push(query.desde);
    }
    if (query.hasta) {
      if (!isoDate.safeParse(query.hasta).success) throw new ApiError(400, 'Fecha hasta no válida.', 'FILTRO_INVALIDO');
      filters.push('g.fecha <= ?');
      params.push(query.hasta);
    }
    if (typeof query.q === 'string' && query.q.trim()) {
      const term = `%${query.q.trim()}%`;
      filters.push('(g.descripcion LIKE ? OR g.categoria LIKE ? OR g.numero_comprobante LIKE ? OR g.beneficiario LIKE ?)');
      params.push(term, term, term, term);
    }

    const expenses = await many(
      pool,
      `SELECT g.*, a.nombre AS actividad_nombre, a.codigo AS actividad_codigo,
         e.nombre AS etapa_nombre, p.nombre AS proveedor_nombre,
         (SELECT d.id FROM documentos d WHERE d.gasto_id = g.id ORDER BY d.id LIMIT 1) AS soporte_id,
         (SELECT COUNT(*) FROM documentos d WHERE d.gasto_id = g.id) AS total_documentos
       FROM gastos g
       LEFT JOIN actividades a ON a.id = g.actividad_id
       LEFT JOIN etapas e ON e.id = a.etapa_id
       LEFT JOIN proveedores p ON p.id = g.proveedor_id
       WHERE ${filters.join(' AND ')}
       ORDER BY g.fecha DESC, g.id DESC`,
      params,
    );
    return ok(res, expenses);
  }),
);

expensesRouter.post(
  '/proyectos/:id/gastos',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
    const data = parseBody(manualExpenseSchema, req.body);
    if (!data.proveedorId && !data.beneficiario) {
      throw new ApiError(400, 'Indica un proveedor registrado o un beneficiario.', 'BENEFICIARIO_REQUERIDO');
    }
    await validateManualReferences(projectId, data);

    const id = await withTransaction(async (connection) => {
      const [result] = await connection.query(
        `INSERT INTO gastos
          (proyecto_id, actividad_id, categoria, tipo, descripcion, valor, fecha, proveedor_id,
           beneficiario, metodo_pago, numero_comprobante, observaciones, origen, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`,
        [
          projectId,
          data.actividadId,
          data.categoria,
          data.tipo,
          data.descripcion,
          data.valor,
          data.fecha,
          data.proveedorId,
          data.beneficiario,
          data.metodoPago,
          data.numeroComprobante,
          data.observaciones,
          req.user.id,
          req.user.id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: projectId,
        entidad: 'gasto',
        entidadId: result.insertId,
        accion: 'crear_gasto_manual',
        descripcion: `Gasto manual registrado: ${data.descripcion}`,
        despues: data,
        usuarioId: req.user.id,
      });
      return result.insertId;
    });
    return ok(res, await findExpense(id), 201);
  }),
);

expensesRouter.patch(
  '/gastos/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'gasto');
    const before = await findExpense(id);
    if (before.origen !== 'manual') {
      throw new ApiError(409, 'Los pagos de materiales y mano de obra se corrigen desde su módulo de origen.', 'GASTO_NO_EDITABLE');
    }
    if (before.anulado_en) throw new ApiError(409, 'El gasto está anulado y no se puede editar.', 'GASTO_ANULADO');
    const data = parseBody(manualExpenseSchema.partial(), req.body);
    const merged = {
      fecha: data.fecha ?? before.fecha,
      descripcion: data.descripcion ?? before.descripcion,
      categoria: data.categoria ?? before.categoria,
      tipo: data.tipo ?? before.tipo,
      actividadId: data.actividadId !== undefined ? data.actividadId : before.actividad_id,
      valor: data.valor ?? before.valor,
      proveedorId: data.proveedorId !== undefined ? data.proveedorId : before.proveedor_id,
      beneficiario: data.beneficiario !== undefined ? data.beneficiario : before.beneficiario,
      metodoPago: data.metodoPago ?? before.metodo_pago,
      numeroComprobante: data.numeroComprobante !== undefined ? data.numeroComprobante : before.numero_comprobante,
      observaciones: data.observaciones !== undefined ? data.observaciones : before.observaciones,
    };
    if (!merged.proveedorId && !merged.beneficiario) {
      throw new ApiError(400, 'Indica un proveedor registrado o un beneficiario.', 'BENEFICIARIO_REQUERIDO');
    }
    await validateManualReferences(before.proyecto_id, merged, pool, { requireActiveSupplier: false });

    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE gastos SET fecha = ?, descripcion = ?, categoria = ?, tipo = ?, actividad_id = ?,
          valor = ?, proveedor_id = ?, beneficiario = ?, metodo_pago = ?, numero_comprobante = ?,
          observaciones = ?, updated_by = ? WHERE id = ?`,
        [
          merged.fecha,
          merged.descripcion,
          merged.categoria,
          merged.tipo,
          merged.actividadId,
          merged.valor,
          merged.proveedorId,
          merged.beneficiario,
          merged.metodoPago,
          merged.numeroComprobante,
          merged.observaciones,
          req.user.id,
          id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'gasto',
        entidadId: id,
        accion: 'actualizar_gasto_manual',
        descripcion: `Gasto manual actualizado: ${merged.descripcion}`,
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await findExpense(id));
  }),
);

expensesRouter.post(
  '/gastos/:id/anular',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'gasto');
    const before = await findExpense(id);
    if (before.anulado_en) throw new ApiError(409, 'El gasto ya está anulado.', 'GASTO_ANULADO');
    const motivo = optionalText(300, 'El motivo').parse(req.body?.motivo ?? null);

    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE gastos SET anulado_en = CURRENT_TIMESTAMP(6), anulado_por = ?, motivo_anulacion = ?, updated_by = ?
         WHERE id = ?`,
        [req.user.id, motivo, req.user.id, id],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'gasto',
        entidadId: id,
        accion: 'anular_gasto',
        descripcion: `Gasto anulado: ${before.descripcion}`,
        antes: before,
        despues: { anulado: true, motivo },
        usuarioId: req.user.id,
      });
    });
    return ok(res, await findExpense(id));
  }),
);

// ── Partidas presupuestales de otros conceptos ───────────────────────────
// Legado: no forman parte del presupuesto de obra actual. El presupuesto se
// construye exclusivamente con materiales y mano de obra de las actividades.

expensesRouter.get(
  '/proyectos/:id/presupuesto-partidas',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
    const items = await many(
      pool,
      'SELECT * FROM presupuesto_partidas WHERE proyecto_id = ? ORDER BY activo DESC, tipo, categoria, id',
      [projectId],
    );
    return ok(res, items);
  }),
);

expensesRouter.post(
  '/proyectos/:id/presupuesto-partidas',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
    const data = parseBody(budgetItemSchema, req.body);
    const id = await withTransaction(async (connection) => {
      const [result] = await connection.query(
        `INSERT INTO presupuesto_partidas
          (proyecto_id, tipo, categoria, descripcion, valor_presupuestado, observaciones, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          projectId,
          data.tipo,
          data.categoria,
          data.descripcion,
          data.valorPresupuestado,
          data.observaciones,
          req.user.id,
          req.user.id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: projectId,
        entidad: 'presupuesto_partida',
        entidadId: result.insertId,
        accion: 'crear',
        descripcion: `Partida presupuestal creada: ${data.descripcion}`,
        despues: data,
        usuarioId: req.user.id,
      });
      return result.insertId;
    });
    return ok(res, await one(pool, 'SELECT * FROM presupuesto_partidas WHERE id = ?', [id]), 201);
  }),
);

expensesRouter.patch(
  '/presupuesto-partidas/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'partida presupuestal');
    const before = await one(pool, 'SELECT * FROM presupuesto_partidas WHERE id = ?', [id]);
    if (!before) throw new ApiError(404, 'Partida presupuestal no encontrada.', 'NO_ENCONTRADO');
    const data = parseBody(budgetItemSchema.partial(), req.body);
    const merged = {
      tipo: data.tipo ?? before.tipo,
      categoria: data.categoria ?? before.categoria,
      descripcion: data.descripcion ?? before.descripcion,
      valor_presupuestado: data.valorPresupuestado ?? before.valor_presupuestado,
      observaciones: data.observaciones !== undefined ? data.observaciones : before.observaciones,
      activo: data.activo !== undefined ? data.activo : Boolean(before.activo),
    };
    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE presupuesto_partidas SET tipo = ?, categoria = ?, descripcion = ?,
          valor_presupuestado = ?, observaciones = ?, activo = ?, updated_by = ? WHERE id = ?`,
        [
          merged.tipo,
          merged.categoria,
          merged.descripcion,
          merged.valor_presupuestado,
          merged.observaciones,
          merged.activo ? 1 : 0,
          req.user.id,
          id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'presupuesto_partida',
        entidadId: id,
        accion: 'actualizar',
        descripcion: `Partida presupuestal actualizada: ${merged.descripcion}`,
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await one(pool, 'SELECT * FROM presupuesto_partidas WHERE id = ?', [id]));
  }),
);

expensesRouter.delete(
  '/presupuesto-partidas/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'partida presupuestal');
    const before = await one(pool, 'SELECT * FROM presupuesto_partidas WHERE id = ?', [id]);
    if (!before) throw new ApiError(404, 'Partida presupuestal no encontrada.', 'NO_ENCONTRADO');
    if (!before.activo) return ok(res, before);
    await withTransaction(async (connection) => {
      await connection.query('UPDATE presupuesto_partidas SET activo = 0, updated_by = ? WHERE id = ?', [req.user.id, id]);
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'presupuesto_partida',
        entidadId: id,
        accion: 'anular',
        descripcion: `Partida presupuestal anulada: ${before.descripcion}`,
        antes: before,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await one(pool, 'SELECT * FROM presupuesto_partidas WHERE id = ?', [id]));
  }),
);
