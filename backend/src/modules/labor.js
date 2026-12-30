import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import {
  ApiError,
  asyncRoute,
  isoDate,
  money,
  ok,
  optionalText,
  parseBody,
  parseId,
  positiveMoney,
  trimmed,
} from '../lib/http.js';
import { many, one } from '../lib/db-helpers.js';
import { writeAudit } from '../lib/audit.js';
import { cents, centsToDecimal } from '../lib/money.js';

export const laborRouter = Router();

const paymentMethods = ['efectivo', 'transferencia', 'tarjeta', 'cheque', 'otro'];

const laborSchema = z.object({
  descripcion: trimmed(255, 'La descripción del trabajo'),
  responsable: trimmed(160, 'El responsable o contratista'),
  valorPresupuestado: money,
  valorComprometido: money,
  observaciones: optionalText(5000, 'Las observaciones'),
});

const laborPaymentSchema = z.object({
  fecha: isoDate,
  valor: positiveMoney,
  metodoPago: z.enum(paymentMethods),
  numeroComprobante: optionalText(80, 'El número de comprobante'),
  observaciones: optionalText(5000, 'Las observaciones'),
});

async function findLabor(id, db = pool) {
  const labor = await one(
    db,
    `SELECT mo.*, a.nombre AS actividad_nombre, a.codigo AS actividad_codigo, a.eliminada_en,
       a.activa AS actividad_activa, e.id AS etapa_id, e.codigo AS etapa_codigo,
       e.nombre AS etapa_nombre, e.proyecto_id
     FROM mano_obra mo
     JOIN actividades a ON a.id = mo.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     WHERE mo.id = ?`,
    [id],
  );
  if (!labor) throw new ApiError(404, 'Registro de mano de obra no encontrado.', 'NO_ENCONTRADO');
  return labor;
}

async function assignmentSummary(id, db = pool) {
  const labor = await one(
    db,
    `SELECT mo.*, a.nombre AS actividad_nombre, a.codigo AS actividad_codigo, a.eliminada_en,
       a.activa AS actividad_activa, e.id AS etapa_id, e.codigo AS etapa_codigo,
       e.nombre AS etapa_nombre, e.proyecto_id,
       COALESCE(p.pagado, 0) AS pagado,
       ROUND(mo.valor_comprometido - COALESCE(p.pagado, 0), 2) AS saldo_pendiente,
       ROUND(mo.valor_presupuestado - COALESCE(p.pagado, 0), 2) AS diferencia_presupuesto,
       ROUND(mo.valor_comprometido - mo.valor_presupuestado, 2) AS diferencia_comprometido,
       CASE
         WHEN COALESCE(p.pagado, 0) <= 0 THEN 'pendiente'
         WHEN COALESCE(p.pagado, 0) < mo.valor_comprometido THEN 'parcial'
         ELSE 'pagado'
       END AS estado_pago
     FROM mano_obra mo
     JOIN actividades a ON a.id = mo.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     LEFT JOIN (
       SELECT pmo.mano_obra_id, SUM(g.valor) AS pagado
       FROM pagos_mano_obra pmo JOIN gastos g ON g.id = pmo.gasto_id
       WHERE g.anulado_en IS NULL
       GROUP BY pmo.mano_obra_id
     ) p ON p.mano_obra_id = mo.id
     WHERE mo.id = ?`,
    [id],
  );
  if (!labor) throw new ApiError(404, 'Registro de mano de obra no encontrado.', 'NO_ENCONTRADO');
  const payments = await many(
    db,
    `SELECT pmo.id, pmo.mano_obra_id, pmo.gasto_id, pmo.observaciones,
       g.valor, g.fecha, g.metodo_pago, g.numero_comprobante, g.descripcion,
       g.anulado_en, g.motivo_anulacion, g.anulado_por
     FROM pagos_mano_obra pmo JOIN gastos g ON g.id = pmo.gasto_id
     WHERE pmo.mano_obra_id = ? ORDER BY g.fecha DESC, pmo.id DESC`,
    [id],
  );
  return { ...labor, pagos: payments };
}

laborRouter.get(
  '/proyectos/:id/mano-obra/resumen',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
    const rows = await many(
      pool,
      `SELECT mo.*, a.codigo AS actividad_codigo, a.nombre AS actividad_nombre,
         e.id AS etapa_id, e.codigo AS etapa_codigo, e.nombre AS etapa_nombre,
         COALESCE(p.pagado, 0) AS pagado,
         ROUND(mo.valor_comprometido - COALESCE(p.pagado, 0), 2) AS saldo_pendiente,
         ROUND(mo.valor_presupuestado - COALESCE(p.pagado, 0), 2) AS diferencia_presupuesto,
         ROUND(mo.valor_comprometido - mo.valor_presupuestado, 2) AS diferencia_comprometido,
         CASE
           WHEN COALESCE(p.pagado, 0) <= 0 THEN 'pendiente'
           WHEN COALESCE(p.pagado, 0) < mo.valor_comprometido THEN 'parcial'
           ELSE 'pagado'
         END AS estado_pago
       FROM mano_obra mo
       JOIN actividades a ON a.id = mo.actividad_id
       JOIN etapas e ON e.id = a.etapa_id
       LEFT JOIN (
         SELECT pmo.mano_obra_id, SUM(g.valor) AS pagado
         FROM pagos_mano_obra pmo JOIN gastos g ON g.id = pmo.gasto_id
         WHERE g.anulado_en IS NULL GROUP BY pmo.mano_obra_id
       ) p ON p.mano_obra_id = mo.id
       WHERE e.proyecto_id = ? AND a.eliminada_en IS NULL
       ORDER BY e.orden, e.codigo, a.orden, a.codigo, mo.id`,
      [projectId],
    );
    return ok(res, rows);
  }),
);

laborRouter.post(
  '/actividades/:id/mano-obra',
  asyncRoute(async (req, res) => {
    const activityId = parseId(req.params.id, 'actividad');
    const activity = await one(
      pool,
      `SELECT a.id, a.eliminada_en, e.proyecto_id FROM actividades a
       JOIN etapas e ON e.id = a.etapa_id WHERE a.id = ?`,
      [activityId],
    );
    if (!activity) throw new ApiError(404, 'Actividad no encontrada.', 'NO_ENCONTRADO');
    if (activity.eliminada_en) throw new ApiError(409, 'La actividad está eliminada.', 'ACTIVIDAD_ELIMINADA');
    const data = parseBody(laborSchema, req.body);

    const laborId = await withTransaction(async (connection) => {
      const [result] = await connection.query(
        `INSERT INTO mano_obra
          (actividad_id, descripcion, responsable, valor_presupuestado, valor_comprometido,
           observaciones, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          activityId,
          data.descripcion,
          data.responsable,
          data.valorPresupuestado,
          data.valorComprometido,
          data.observaciones,
          req.user.id,
          req.user.id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: activity.proyecto_id,
        entidad: 'mano_obra',
        entidadId: result.insertId,
        accion: 'crear',
        descripcion: `Mano de obra registrada: ${data.descripcion}`,
        despues: data,
        usuarioId: req.user.id,
      });
      return result.insertId;
    });
    return ok(res, await assignmentSummary(laborId), 201);
  }),
);

laborRouter.patch(
  '/mano-obra/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'mano de obra');
    const before = await findLabor(id);
    const data = parseBody(laborSchema.partial(), req.body);
    const paidRow = await one(
      pool,
      `SELECT COALESCE(SUM(g.valor), 0) AS pagado FROM pagos_mano_obra pmo
       JOIN gastos g ON g.id = pmo.gasto_id
       WHERE pmo.mano_obra_id = ? AND g.anulado_en IS NULL`,
      [id],
    );
    const merged = {
      descripcion: data.descripcion ?? before.descripcion,
      responsable: data.responsable ?? before.responsable,
      valor_presupuestado: data.valorPresupuestado ?? before.valor_presupuestado,
      valor_comprometido: data.valorComprometido ?? before.valor_comprometido,
      observaciones: data.observaciones !== undefined ? data.observaciones : before.observaciones,
    };
    if (cents(merged.valor_comprometido) < cents(paidRow.pagado)) {
      throw new ApiError(409, 'El valor comprometido no puede ser menor que lo ya pagado.', 'COMPROMISO_MENOR_A_PAGADO');
    }
    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE mano_obra SET descripcion = ?, responsable = ?, valor_presupuestado = ?,
          valor_comprometido = ?, observaciones = ?, updated_by = ? WHERE id = ?`,
        [
          merged.descripcion,
          merged.responsable,
          merged.valor_presupuestado,
          merged.valor_comprometido,
          merged.observaciones,
          req.user.id,
          id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'mano_obra',
        entidadId: id,
        accion: 'actualizar',
        descripcion: `Mano de obra actualizada: ${merged.descripcion}`,
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await assignmentSummary(id));
  }),
);

laborRouter.delete(
  '/mano-obra/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'mano de obra');
    const before = await findLabor(id);
    const counts = await one(pool, 'SELECT COUNT(*) AS pagos FROM pagos_mano_obra WHERE mano_obra_id = ?', [id]);
    if (Number(counts.pagos) > 0) {
      throw new ApiError(
        409,
        'El registro tiene pagos y no se puede eliminar; se conserva para trazabilidad. Puedes ajustar su presupuesto o compromiso.',
        'MANO_OBRA_CON_PAGOS',
      );
    }
    await withTransaction(async (connection) => {
      await connection.query('DELETE FROM mano_obra WHERE id = ?', [id]);
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'mano_obra',
        entidadId: id,
        accion: 'eliminar',
        descripcion: `Mano de obra eliminada: ${before.descripcion}`,
        antes: before,
        usuarioId: req.user.id,
      });
    });
    return ok(res, { eliminado: true });
  }),
);

laborRouter.post(
  '/mano-obra/:id/pagos',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'mano de obra');
    const labor = await findLabor(id);
    if (labor.eliminada_en) throw new ApiError(409, 'La actividad está eliminada.', 'ACTIVIDAD_ELIMINADA');
    const payment = parseBody(laborPaymentSchema, req.body);
    const paid = await one(
      pool,
      `SELECT COALESCE(SUM(g.valor), 0) AS pagado FROM pagos_mano_obra pmo
       JOIN gastos g ON g.id = pmo.gasto_id
       WHERE pmo.mano_obra_id = ? AND g.anulado_en IS NULL`,
      [id],
    );
    const outstanding = cents(labor.valor_comprometido) - cents(paid.pagado);
    if (cents(payment.valor) > outstanding) {
      throw new ApiError(400, 'El pago supera el saldo pendiente del valor comprometido.', 'PAGO_EXCEDE_SALDO');
    }

    await withTransaction(async (connection) => {
      const [expenseResult] = await connection.query(
        `INSERT INTO gastos
          (proyecto_id, actividad_id, categoria, tipo, descripcion, valor, fecha, proveedor_id,
           beneficiario, metodo_pago, numero_comprobante, observaciones, origen, created_by, updated_by)
         VALUES (?, ?, 'Mano de obra', 'mano_obra', ?, ?, ?, NULL, ?, ?, ?, ?, 'pago_mano_obra', ?, ?)`,
        [
          labor.proyecto_id,
          labor.actividad_id,
          `Pago de mano de obra: ${labor.descripcion}`.slice(0, 255),
          payment.valor,
          payment.fecha,
          labor.responsable,
          payment.metodoPago,
          payment.numeroComprobante,
          payment.observaciones,
          req.user.id,
          req.user.id,
        ],
      );
      const expenseId = expenseResult.insertId;
      const [paymentResult] = await connection.query(
        `INSERT INTO pagos_mano_obra (mano_obra_id, gasto_id, created_by) VALUES (?, ?, ?)`,
        [id, expenseId, req.user.id],
      );
      await writeAudit(connection, {
        proyectoId: labor.proyecto_id,
        entidad: 'mano_obra',
        entidadId: id,
        accion: 'registrar_pago',
        descripcion: `Pago de mano de obra: ${labor.descripcion}`,
        despues: {
          ...payment,
          pago_id: paymentResult.insertId,
          gasto_id: expenseId,
          saldo_anterior: centsToDecimal(outstanding),
        },
        usuarioId: req.user.id,
      });
    });
    return ok(res, await assignmentSummary(id), 201);
  }),
);
