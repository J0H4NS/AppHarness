import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import {
  ApiError,
  asyncRoute,
  booleanFlag,
  isoDate,
  money,
  ok,
  optionalId,
  optionalText,
  parseBody,
  parseId,
  percentage,
  positiveMoney,
  positiveQuantity,
  quantity,
  trimmed,
} from '../lib/http.js';
import { many, one } from '../lib/db-helpers.js';
import { writeAudit } from '../lib/audit.js';
import { cents, centsToDecimal, quantityByPriceCents, sumCents } from '../lib/money.js';

export const materialsRouter = Router();

const paymentMethods = ['efectivo', 'transferencia', 'tarjeta', 'cheque', 'otro'];

const supplierSchema = z.object({
  nombre: trimmed(180, 'El nombre del proveedor'),
  nit: optionalText(40, 'El NIT'),
  contacto: optionalText(120, 'El contacto'),
  telefono: optionalText(50, 'El teléfono'),
  email: optionalText(190, 'El correo'),
  direccion: optionalText(255, 'La dirección'),
  notas: optionalText(5000, 'Las notas'),
  activo: booleanFlag.optional(),
});

const materialSchema = z.object({
  nombre: trimmed(180, 'El nombre del material'),
  descripcion: optionalText(5000, 'La descripción'),
  unidadMedida: trimmed(40, 'La unidad de medida'),
  activo: booleanFlag.optional(),
});

const materialLineSchema = z.object({
  materialId: z.coerce.number().int().positive(),
  cantidadPresupuestada: quantity,
  precioUnitarioPresupuestado: money,
  observaciones: optionalText(5000, 'Las observaciones'),
});

const paymentSchema = z.object({
  fecha: isoDate,
  valor: positiveMoney,
  metodoPago: z.enum(paymentMethods),
  numeroComprobante: optionalText(80, 'El número de comprobante'),
  observaciones: optionalText(5000, 'Las observaciones'),
});

const purchaseSchema = z.object({
  fechaCompra: isoDate,
  cantidad: positiveQuantity,
  precioUnitario: money,
  proveedorId: z.coerce.number().int().positive(),
  numeroFactura: optionalText(80, 'El número de factura'),
  observaciones: optionalText(5000, 'Las observaciones'),
  pago: paymentSchema.optional().nullable(),
});

async function findSupplier(id, db = pool) {
  const supplier = await one(db, 'SELECT * FROM proveedores WHERE id = ?', [id]);
  if (!supplier) throw new ApiError(404, 'Proveedor no encontrado.', 'NO_ENCONTRADO');
  return supplier;
}

async function findMaterial(id, db = pool) {
  const material = await one(
    db,
    `SELECT m.*, p.nombre AS proyecto_nombre FROM materiales m
     JOIN proyectos p ON p.id = m.proyecto_id WHERE m.id = ?`,
    [id],
  );
  if (!material) throw new ApiError(404, 'Material no encontrado.', 'NO_ENCONTRADO');
  return material;
}

async function findLine(id, db = pool) {
  const line = await one(
    db,
    `SELECT am.*, a.nombre AS actividad_nombre, a.codigo AS actividad_codigo, a.eliminada_en,
       a.activa AS actividad_activa, e.nombre AS etapa_nombre, e.codigo AS etapa_codigo,
       e.proyecto_id, m.nombre AS material_nombre, m.descripcion AS material_descripcion,
       m.unidad_medida, m.activo AS material_activo
     FROM actividad_materiales am
     JOIN actividades a ON a.id = am.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     JOIN materiales m ON m.id = am.material_id
     WHERE am.id = ?`,
    [id],
  );
  if (!line) throw new ApiError(404, 'Línea de material no encontrada.', 'NO_ENCONTRADO');
  return line;
}

async function findPurchase(id, db = pool) {
  const purchase = await one(
    db,
    `SELECT c.*, am.actividad_id, am.material_id, e.proyecto_id, e.id AS etapa_id,
       a.nombre AS actividad_nombre, a.codigo AS actividad_codigo,
       m.nombre AS material_nombre, p.nombre AS proveedor_nombre, p.activo AS proveedor_activo
     FROM compras_materiales c
     JOIN actividad_materiales am ON am.id = c.actividad_material_id
     JOIN actividades a ON a.id = am.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     JOIN materiales m ON m.id = am.material_id
     LEFT JOIN proveedores p ON p.id = c.proveedor_id
     WHERE c.id = ?`,
    [id],
  );
  if (!purchase) throw new ApiError(404, 'Compra no encontrada.', 'NO_ENCONTRADO');
  return purchase;
}

async function lineSummary(id, db = pool) {
  const line = await one(
    db,
    `SELECT am.*, a.nombre AS actividad_nombre, a.codigo AS actividad_codigo, a.eliminada_en,
       a.activa AS actividad_activa, e.nombre AS etapa_nombre, e.codigo AS etapa_codigo, e.proyecto_id,
       m.nombre AS material_nombre, m.descripcion AS material_descripcion,
       m.unidad_medida, m.activo AS material_activo,
       ROUND(am.cantidad_presupuestada * am.precio_unitario_presupuestado, 2) AS valor_presupuestado,
       COALESCE(c.cantidad_comprada, 0) AS cantidad_comprada,
       COALESCE(c.valor_real, 0) AS valor_real,
       COALESCE(p.pagado, 0) AS pagado,
       ROUND(COALESCE(c.valor_real, 0) - (am.cantidad_presupuestada * am.precio_unitario_presupuestado), 2) AS diferencia,
       ROUND(COALESCE(c.valor_real, 0) - COALESCE(p.pagado, 0), 2) AS por_pagar
     FROM actividad_materiales am
     JOIN actividades a ON a.id = am.actividad_id
     JOIN etapas e ON e.id = a.etapa_id
     JOIN materiales m ON m.id = am.material_id
     LEFT JOIN (
       SELECT c.actividad_material_id, SUM(c.cantidad) AS cantidad_comprada,
         ROUND(SUM(c.cantidad * c.precio_unitario), 2) AS valor_real
       FROM compras_materiales c WHERE c.anulada_en IS NULL
       GROUP BY c.actividad_material_id
     ) c ON c.actividad_material_id = am.id
     LEFT JOIN (
       SELECT c.actividad_material_id, SUM(g.valor) AS pagado
       FROM gastos g JOIN compras_materiales c ON c.id = g.compra_material_id
       WHERE g.origen = 'compra_material' AND g.anulado_en IS NULL AND c.anulada_en IS NULL
       GROUP BY c.actividad_material_id
     ) p ON p.actividad_material_id = am.id
     WHERE am.id = ?`,
    [id],
  );
  if (!line) throw new ApiError(404, 'Línea de material no encontrada.', 'NO_ENCONTRADO');

  const purchases = await many(
    db,
    `SELECT c.*, p.nombre AS proveedor_nombre,
       ROUND(c.cantidad * c.precio_unitario, 2) AS valor_total,
       COALESCE((SELECT SUM(g.valor) FROM gastos g
         WHERE g.compra_material_id = c.id AND g.anulado_en IS NULL), 0) AS pagado,
       ROUND(c.cantidad * c.precio_unitario - COALESCE((SELECT SUM(g.valor) FROM gastos g
         WHERE g.compra_material_id = c.id AND g.anulado_en IS NULL), 0), 2) AS por_pagar,
       (SELECT d.id FROM documentos d WHERE d.compra_material_id = c.id ORDER BY d.id LIMIT 1) AS soporte_id
     FROM compras_materiales c
     LEFT JOIN proveedores p ON p.id = c.proveedor_id
     WHERE c.actividad_material_id = ?
     ORDER BY c.fecha_compra DESC, c.id DESC`,
    [id],
  );

  const paymentRows = await many(
    db,
    `SELECT g.id, g.compra_material_id, g.fecha, g.valor, g.metodo_pago, g.numero_comprobante,
       g.descripcion, g.observaciones, g.anulado_en, g.motivo_anulacion,
       (SELECT d.id FROM documentos d WHERE d.gasto_id = g.id ORDER BY d.id LIMIT 1) AS soporte_id
     FROM gastos g JOIN compras_materiales c ON c.id = g.compra_material_id
     WHERE c.actividad_material_id = ? ORDER BY g.fecha DESC, g.id DESC`,
    [id],
  );

  return {
    ...line,
    compras: purchases.map((purchase) => ({
      ...purchase,
      pagos: paymentRows.filter((payment) => payment.compra_material_id === purchase.id),
    })),
  };
}

function makePurchaseDescription(line, invoice) {
  const text = `Compra de material: ${line.material_nombre}${invoice ? ` · Factura ${invoice}` : ''}`;
  return text.slice(0, 255);
}

async function createMaterialPayment(connection, req, line, supplier, purchaseId, payment, description) {
  const [result] = await connection.query(
    `INSERT INTO gastos
      (proyecto_id, actividad_id, categoria, tipo, descripcion, valor, fecha, proveedor_id,
       beneficiario, metodo_pago, numero_comprobante, observaciones, origen, compra_material_id,
       created_by, updated_by)
     VALUES (?, ?, 'Materiales', 'material', ?, ?, ?, ?, ?, ?, ?, ?, 'compra_material', ?, ?, ?)`,
    [
      line.proyecto_id,
      line.actividad_id,
      description,
      payment.valor,
      payment.fecha,
      supplier?.id ?? null,
      supplier?.nombre ?? null,
      payment.metodoPago,
      payment.numeroComprobante,
      payment.observaciones,
      purchaseId,
      req.user.id,
      req.user.id,
    ],
  );
  return result.insertId;
}

// ── Proveedores ────────────────────────────────────────────────────────────

materialsRouter.get(
  '/proyectos/:id/proveedores',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const includeInactive = req.query.incluirInactivos === 'true';
    const suppliers = await many(
      pool,
      `SELECT p.*,
        (SELECT COUNT(*) FROM compras_materiales c WHERE c.proveedor_id = p.id AND c.anulada_en IS NULL) AS compras,
        (SELECT COALESCE(SUM(c.cantidad * c.precio_unitario), 0) FROM compras_materiales c
          WHERE c.proveedor_id = p.id AND c.anulada_en IS NULL) AS valor_compras
       FROM proveedores p WHERE p.proyecto_id = ? ${includeInactive ? '' : 'AND p.activo = 1'}
       ORDER BY p.activo DESC, p.nombre`,
      [projectId],
    );
    return ok(res, suppliers);
  }),
);

materialsRouter.post(
  '/proyectos/:id/proveedores',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
    const data = parseBody(supplierSchema, req.body);
    const id = await withTransaction(async (connection) => {
      const [result] = await connection.query(
        `INSERT INTO proveedores
          (proyecto_id, nombre, nit, contacto, telefono, email, direccion, notas, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          projectId,
          data.nombre,
          data.nit,
          data.contacto,
          data.telefono,
          data.email,
          data.direccion,
          data.notas,
          req.user.id,
          req.user.id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: projectId,
        entidad: 'proveedor',
        entidadId: result.insertId,
        accion: 'crear',
        descripcion: `Proveedor creado: ${data.nombre}`,
        despues: data,
        usuarioId: req.user.id,
      });
      return result.insertId;
    });
    return ok(res, await findSupplier(id), 201);
  }),
);

materialsRouter.patch(
  '/proveedores/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'proveedor');
    const before = await findSupplier(id);
    const data = parseBody(supplierSchema.partial(), req.body);
    const merged = { ...before, ...data, activo: data.activo !== undefined ? data.activo : Boolean(before.activo) };
    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE proveedores SET nombre = ?, nit = ?, contacto = ?, telefono = ?, email = ?,
          direccion = ?, notas = ?, activo = ?, updated_by = ? WHERE id = ?`,
        [
          merged.nombre,
          merged.nit,
          merged.contacto,
          merged.telefono,
          merged.email,
          merged.direccion,
          merged.notas,
          merged.activo ? 1 : 0,
          req.user.id,
          id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'proveedor',
        entidadId: id,
        accion: 'actualizar',
        descripcion: `Proveedor actualizado: ${merged.nombre}`,
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await findSupplier(id));
  }),
);

materialsRouter.delete(
  '/proveedores/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'proveedor');
    const before = await findSupplier(id);
    if (!before.activo) return ok(res, before);
    await withTransaction(async (connection) => {
      await connection.query('UPDATE proveedores SET activo = 0, updated_by = ? WHERE id = ?', [req.user.id, id]);
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'proveedor',
        entidadId: id,
        accion: 'desactivar',
        descripcion: `Proveedor desactivado: ${before.nombre}`,
        antes: before,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await findSupplier(id));
  }),
);

// ── Catálogo de materiales ────────────────────────────────────────────────

materialsRouter.get(
  '/proyectos/:id/materiales',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const includeInactive = req.query.incluirInactivos === 'true';
    const materials = await many(
      pool,
      `SELECT m.*,
        (SELECT COUNT(*) FROM actividad_materiales am WHERE am.material_id = m.id) AS usos,
        (SELECT COALESCE(SUM(am.cantidad_presupuestada * am.precio_unitario_presupuestado), 0)
          FROM actividad_materiales am WHERE am.material_id = m.id) AS presupuesto
       FROM materiales m WHERE m.proyecto_id = ? ${includeInactive ? '' : 'AND m.activo = 1'}
       ORDER BY m.activo DESC, m.nombre, m.unidad_medida`,
      [projectId],
    );
    return ok(res, materials);
  }),
);

materialsRouter.post(
  '/proyectos/:id/materiales',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
    const data = parseBody(materialSchema, req.body);
    const id = await withTransaction(async (connection) => {
      const [result] = await connection.query(
        `INSERT INTO materiales (proyecto_id, nombre, descripcion, unidad_medida, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [projectId, data.nombre, data.descripcion, data.unidadMedida, req.user.id, req.user.id],
      );
      await writeAudit(connection, {
        proyectoId: projectId,
        entidad: 'material',
        entidadId: result.insertId,
        accion: 'crear',
        descripcion: `Material creado: ${data.nombre}`,
        despues: data,
        usuarioId: req.user.id,
      });
      return result.insertId;
    });
    return ok(res, await findMaterial(id), 201);
  }),
);

materialsRouter.patch(
  '/materiales/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'material');
    const before = await findMaterial(id);
    const data = parseBody(materialSchema.partial(), req.body);
    const merged = { ...before, ...data, activo: data.activo !== undefined ? data.activo : Boolean(before.activo) };
    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE materiales SET nombre = ?, descripcion = ?, unidad_medida = ?, activo = ?, updated_by = ? WHERE id = ?`,
        [merged.nombre, merged.descripcion, merged.unidadMedida, merged.activo ? 1 : 0, req.user.id, id],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'material',
        entidadId: id,
        accion: 'actualizar',
        descripcion: `Material actualizado: ${merged.nombre}`,
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await findMaterial(id));
  }),
);

materialsRouter.delete(
  '/materiales/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'material');
    const before = await findMaterial(id);
    if (!before.activo) return ok(res, before);
    await withTransaction(async (connection) => {
      await connection.query('UPDATE materiales SET activo = 0, updated_by = ? WHERE id = ?', [req.user.id, id]);
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'material',
        entidadId: id,
        accion: 'desactivar',
        descripcion: `Material desactivado: ${before.nombre}`,
        antes: before,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await findMaterial(id));
  }),
);

// ── Resumen y líneas presupuestales de materiales ────────────────────────

materialsRouter.get(
  '/proyectos/:id/materiales/resumen',
  asyncRoute(async (req, res) => {
    const projectId = parseId(req.params.id, 'proyecto');
    const project = await one(pool, 'SELECT id FROM proyectos WHERE id = ?', [projectId]);
    if (!project) throw new ApiError(404, 'Proyecto no encontrado.', 'NO_ENCONTRADO');
    const params = [projectId];
    let search = '';
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      search = 'AND (m.nombre LIKE ? OR a.nombre LIKE ? OR a.codigo LIKE ?)';
      const term = `%${req.query.q.trim()}%`;
      params.push(term, term, term);
    }

    const rows = await many(
      pool,
      `SELECT am.id, am.actividad_id, a.codigo AS actividad_codigo, a.nombre AS actividad_nombre,
         e.id AS etapa_id, e.codigo AS etapa_codigo, e.nombre AS etapa_nombre,
         m.id AS material_id, m.nombre AS material_nombre, m.unidad_medida,
         am.cantidad_presupuestada, am.precio_unitario_presupuestado,
         ROUND(am.cantidad_presupuestada * am.precio_unitario_presupuestado, 2) AS valor_presupuestado,
         COALESCE(c.cantidad_comprada, 0) AS cantidad_comprada,
       ROUND(COALESCE(c.valor_real, 0), 2) AS valor_real,
         COALESCE(p.pagado, 0) AS pagado,
         ROUND(COALESCE(c.valor_real, 0) - (am.cantidad_presupuestada * am.precio_unitario_presupuestado), 2) AS diferencia,
         ROUND(COALESCE(c.valor_real, 0) - COALESCE(p.pagado, 0), 2) AS por_pagar,
         (SELECT COUNT(*) FROM compras_materiales c2 WHERE c2.actividad_material_id = am.id AND c2.anulada_en IS NULL) AS total_compras
       FROM actividad_materiales am
       JOIN actividades a ON a.id = am.actividad_id
       JOIN etapas e ON e.id = a.etapa_id
       JOIN materiales m ON m.id = am.material_id
       LEFT JOIN (
         SELECT actividad_material_id, SUM(cantidad) AS cantidad_comprada,
           SUM(cantidad * precio_unitario) AS valor_real
         FROM compras_materiales WHERE anulada_en IS NULL GROUP BY actividad_material_id
       ) c ON c.actividad_material_id = am.id
       LEFT JOIN (
         SELECT c.actividad_material_id, SUM(g.valor) AS pagado
         FROM gastos g JOIN compras_materiales c ON c.id = g.compra_material_id
         WHERE g.origen = 'compra_material' AND g.anulado_en IS NULL AND c.anulada_en IS NULL
         GROUP BY c.actividad_material_id
       ) p ON p.actividad_material_id = am.id
       WHERE e.proyecto_id = ? AND a.eliminada_en IS NULL ${search}
       ORDER BY e.orden, e.codigo, a.orden, a.codigo, m.nombre`,
      params,
    );
    return ok(res, rows);
  }),
);

materialsRouter.post(
  '/actividades/:id/materiales',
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
    const data = parseBody(materialLineSchema, req.body);
    const material = await findMaterial(data.materialId);
    if (material.proyecto_id !== activity.proyecto_id) {
      throw new ApiError(400, 'El material no pertenece al proyecto de la actividad.', 'PROYECTO_INVALIDO');
    }
    if (!material.activo) throw new ApiError(409, 'El material está inactivo.', 'MATERIAL_INACTIVO');

    const lineId = await withTransaction(async (connection) => {
      const [result] = await connection.query(
        `INSERT INTO actividad_materiales
          (actividad_id, material_id, cantidad_presupuestada, precio_unitario_presupuestado,
           observaciones, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          activityId,
          data.materialId,
          data.cantidadPresupuestada,
          data.precioUnitarioPresupuestado,
          data.observaciones,
          req.user.id,
          req.user.id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: activity.proyecto_id,
        entidad: 'actividad_material',
        entidadId: result.insertId,
        accion: 'crear',
        descripcion: `Material presupuestado: ${material.nombre}`,
        despues: data,
        usuarioId: req.user.id,
      });
      return result.insertId;
    });
    return ok(res, await lineSummary(lineId), 201);
  }),
);

materialsRouter.get(
  '/actividad-materiales/:id',
  asyncRoute(async (req, res) => {
    return ok(res, await lineSummary(parseId(req.params.id, 'línea de material')));
  }),
);

materialsRouter.patch(
  '/actividad-materiales/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'línea de material');
    const before = await findLine(id);
    const data = parseBody(materialLineSchema.partial().omit({ materialId: true }), req.body);
    const merged = {
      ...before,
      ...data,
      cantidad_presupuestada: data.cantidadPresupuestada ?? before.cantidad_presupuestada,
      precio_unitario_presupuestado:
        data.precioUnitarioPresupuestado ?? before.precio_unitario_presupuestado,
      observaciones: data.observaciones !== undefined ? data.observaciones : before.observaciones,
    };
    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE actividad_materiales SET cantidad_presupuestada = ?, precio_unitario_presupuestado = ?,
          observaciones = ?, updated_by = ? WHERE id = ?`,
        [
          merged.cantidad_presupuestada,
          merged.precio_unitario_presupuestado,
          merged.observaciones,
          req.user.id,
          id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'actividad_material',
        entidadId: id,
        accion: 'actualizar',
        descripcion: `Presupuesto de material actualizado: ${before.material_nombre}`,
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await lineSummary(id));
  }),
);

materialsRouter.delete(
  '/actividad-materiales/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'línea de material');
    const before = await findLine(id);
    const counts = await one(
      pool,
      'SELECT COUNT(*) AS compras FROM compras_materiales WHERE actividad_material_id = ?',
      [id],
    );
    if (Number(counts.compras) > 0) {
      throw new ApiError(
        409,
        'La línea tiene compras registradas y no se puede eliminar. Puedes ajustar el presupuesto o anular las compras.',
        'MATERIAL_CON_COMPRAS',
      );
    }
    await withTransaction(async (connection) => {
      await connection.query('DELETE FROM actividad_materiales WHERE id = ?', [id]);
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'actividad_material',
        entidadId: id,
        accion: 'eliminar',
        descripcion: `Línea de material eliminada: ${before.material_nombre}`,
        antes: before,
        usuarioId: req.user.id,
      });
    });
    return ok(res, { eliminada: true });
  }),
);

// ── Compras y pagos de materiales ────────────────────────────────────────

materialsRouter.post(
  '/actividad-materiales/:id/compras',
  asyncRoute(async (req, res) => {
    const lineId = parseId(req.params.id, 'línea de material');
    const line = await findLine(lineId);
    if (line.eliminada_en) throw new ApiError(409, 'La actividad está eliminada.', 'ACTIVIDAD_ELIMINADA');
    if (!line.material_activo) {
      throw new ApiError(409, 'El material está inactivo; actívalo en el catálogo para registrar nuevas compras.', 'MATERIAL_INACTIVO');
    }
    const data = parseBody(purchaseSchema, req.body);
    const supplier = await findSupplier(data.proveedorId);
    if (supplier.proyecto_id !== line.proyecto_id) {
      throw new ApiError(400, 'El proveedor no pertenece al proyecto.', 'PROYECTO_INVALIDO');
    }
    if (!supplier.activo) throw new ApiError(409, 'El proveedor está inactivo.', 'PROVEEDOR_INACTIVO');

    const totalCents = quantityByPriceCents(data.cantidad, data.precioUnitario);
    if (data.pago && cents(data.pago.valor) > totalCents) {
      throw new ApiError(400, 'El pago inicial no puede superar el valor total de la compra.', 'PAGO_EXCEDE_TOTAL');
    }

    await withTransaction(async (connection) => {
      const [purchaseResult] = await connection.query(
        `INSERT INTO compras_materiales
          (actividad_material_id, fecha_compra, cantidad, precio_unitario, proveedor_id, numero_factura,
           observaciones, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          lineId,
          data.fechaCompra,
          data.cantidad,
          data.precioUnitario,
          data.proveedorId,
          data.numeroFactura,
          data.observaciones,
          req.user.id,
          req.user.id,
        ],
      );
      const purchaseId = purchaseResult.insertId;
      let paymentId = null;
      if (data.pago) {
        paymentId = await createMaterialPayment(
          connection,
          req,
          line,
          supplier,
          purchaseId,
          data.pago,
          makePurchaseDescription(line, data.numeroFactura),
        );
      }
      await writeAudit(connection, {
        proyectoId: line.proyecto_id,
        entidad: 'compra_material',
        entidadId: purchaseId,
        accion: 'crear',
        descripcion: `Compra registrada: ${line.material_nombre} (${data.fechaCompra})`,
        despues: { ...data, valor_total: centsToDecimal(totalCents), gasto_inicial_id: paymentId },
        usuarioId: req.user.id,
      });
    });
    return ok(res, await lineSummary(lineId), 201);
  }),
);

materialsRouter.patch(
  '/compras-materiales/:id',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'compra');
    const before = await findPurchase(id);
    if (before.anulada_en) throw new ApiError(409, 'La compra está anulada y no se puede editar.', 'COMPRA_ANULADA');
    const data = parseBody(
      purchaseSchema.omit({ pago: true }).partial().extend({
        proveedorId: z.coerce.number().int().positive(),
        fechaCompra: isoDate,
        cantidad: positiveQuantity,
        precioUnitario: money,
      }).partial(),
      req.body,
    );
    const supplierId = data.proveedorId ?? before.proveedor_id;
    const supplier = await findSupplier(supplierId);
    if (supplier.proyecto_id !== before.proyecto_id) {
      throw new ApiError(400, 'El proveedor no pertenece al proyecto.', 'PROYECTO_INVALIDO');
    }
    const merged = {
      fecha_compra: data.fechaCompra ?? before.fecha_compra,
      cantidad: data.cantidad ?? before.cantidad,
      precio_unitario: data.precioUnitario ?? before.precio_unitario,
      proveedor_id: supplierId,
      numero_factura: data.numeroFactura !== undefined ? data.numeroFactura : before.numero_factura,
      observaciones: data.observaciones !== undefined ? data.observaciones : before.observaciones,
    };
    const paidRow = await one(
      pool,
      `SELECT COALESCE(SUM(valor), 0) AS pagado FROM gastos
       WHERE compra_material_id = ? AND anulado_en IS NULL`,
      [id],
    );
    const newTotal = quantityByPriceCents(merged.cantidad, merged.precio_unitario);
    if (newTotal < cents(paidRow.pagado)) {
      throw new ApiError(409, 'El nuevo valor total no puede ser menor que lo ya pagado.', 'TOTAL_MENOR_A_PAGADO');
    }

    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE compras_materiales SET fecha_compra = ?, cantidad = ?, precio_unitario = ?, proveedor_id = ?,
          numero_factura = ?, observaciones = ?, updated_by = ? WHERE id = ?`,
        [
          merged.fecha_compra,
          merged.cantidad,
          merged.precio_unitario,
          merged.proveedor_id,
          merged.numero_factura,
          merged.observaciones,
          req.user.id,
          id,
        ],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'compra_material',
        entidadId: id,
        accion: 'actualizar',
        descripcion: `Compra actualizada: ${before.material_nombre}`,
        antes: before,
        despues: merged,
        usuarioId: req.user.id,
      });
    });
    return ok(res, await lineSummary(before.actividad_material_id));
  }),
);

materialsRouter.post(
  '/compras-materiales/:id/pagos',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'compra');
    const purchase = await findPurchase(id);
    if (purchase.anulada_en) throw new ApiError(409, 'La compra está anulada.', 'COMPRA_ANULADA');
    const payment = parseBody(paymentSchema, req.body);
    const line = await findLine(purchase.actividad_material_id);
    const total = quantityByPriceCents(purchase.cantidad, purchase.precio_unitario);
    const paidRow = await one(
      pool,
      `SELECT COALESCE(SUM(valor), 0) AS pagado FROM gastos
       WHERE compra_material_id = ? AND anulado_en IS NULL`,
      [id],
    );
    if (cents(payment.valor) > total - cents(paidRow.pagado)) {
      throw new ApiError(400, 'El pago supera el saldo pendiente de la compra.', 'PAGO_EXCEDE_SALDO');
    }
    const supplier = purchase.proveedor_id ? await findSupplier(purchase.proveedor_id) : null;
    await withTransaction(async (connection) => {
      const paymentId = await createMaterialPayment(
        connection,
        req,
        line,
        supplier,
        id,
        payment,
        makePurchaseDescription(line, purchase.numero_factura),
      );
      await writeAudit(connection, {
        proyectoId: purchase.proyecto_id,
        entidad: 'gasto',
        entidadId: paymentId,
        accion: 'crear_pago_material',
        descripcion: `Pago de material: ${line.material_nombre}`,
        despues: { ...payment, compra_material_id: id },
        usuarioId: req.user.id,
      });
    });
    return ok(res, await lineSummary(purchase.actividad_material_id), 201);
  }),
);

materialsRouter.post(
  '/compras-materiales/:id/anular',
  asyncRoute(async (req, res) => {
    const id = parseId(req.params.id, 'compra');
    const before = await findPurchase(id);
    if (before.anulada_en) throw new ApiError(409, 'La compra ya está anulada.', 'COMPRA_ANULADA');
    const activePayments = await one(
      pool,
      'SELECT COUNT(*) AS pagos FROM gastos WHERE compra_material_id = ? AND anulado_en IS NULL',
      [id],
    );
    if (Number(activePayments.pagos) > 0) {
      throw new ApiError(409, 'La compra tiene pagos vigentes. Anula primero los pagos para conservar la trazabilidad.', 'COMPRA_CON_PAGOS');
    }
    const motivo = optionalText(300, 'El motivo').parse(req.body?.motivo ?? null);
    await withTransaction(async (connection) => {
      await connection.query(
        `UPDATE compras_materiales SET anulada_en = CURRENT_TIMESTAMP(6), anulada_por = ?, motivo_anulacion = ?, updated_by = ?
         WHERE id = ?`,
        [req.user.id, motivo, req.user.id, id],
      );
      await writeAudit(connection, {
        proyectoId: before.proyecto_id,
        entidad: 'compra_material',
        entidadId: id,
        accion: 'anular',
        descripcion: `Compra anulada: ${before.material_nombre}`,
        antes: before,
        despues: { anulada: true, motivo },
        usuarioId: req.user.id,
      });
    });
    return ok(res, await lineSummary(before.actividad_material_id));
  }),
);
