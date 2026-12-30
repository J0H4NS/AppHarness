import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import supertest from 'supertest';

// La base de pruebas se crea y se destruye en cada ejecución. Nunca es la base de desarrollo.
const TEST_DB = 'appharness_test';
process.env.NODE_ENV = 'test';
process.env.DB_NAME = TEST_DB;
process.env.DB_CREATE = 'true';
process.env.NODE_ENV = 'test';

const { env, sslConfig } = await import('../src/config/env.js');
assert.equal(env.DB_NAME, TEST_DB, 'Las pruebas deben ejecutarse sobre la base de pruebas.');
assert.match(TEST_DB, /_test$/, 'El nombre de la base de pruebas debe terminar en _test.');

async function adminConnection() {
  return mysql.createConnection({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    ssl: sslConfig,
    multipleStatements: true,
  });
}

let bootstrapConnection;
try {
  bootstrapConnection = await adminConnection();
  await bootstrapConnection.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
} catch (error) {
  throw new Error(
    `No se pudo preparar la base de pruebas (${env.DB_HOST}:${env.DB_PORT}). Configura DB_HOST, DB_PORT, DB_USER y DB_PASSWORD. Detalle: ${error.message}`,
  );
} finally {
  await bootstrapConnection?.end().catch(() => {});
}

const { runMigrations } = await import('../src/db/migrate.js');
await runMigrations({ silent: true });
const { runSeed } = await import('../src/db/seed.js');
await runSeed({ silent: true });
const { hashPassword } = await import('../src/lib/password.js');
const { pool } = await import('../src/db/pool.js');
const { app } = await import('../src/app.js');
const request = supertest;

const password = 'PruebaSegura2027!';
const email = 'admin@test.local';
await pool.query(
  `INSERT INTO usuarios (nombre, email, password_hash, rol, activo) VALUES (?, ?, ?, 'admin', 1)`,
  ['Administrador de prueba', email, await hashPassword(password)],
);

let agent;
let projectId;
let stageId;
let activityId;
let supplierId;
let materialId;
let lineId;
let purchaseOneId;
let purchaseTwoId;
let laborId;
let budgetItemId;

describe('API AppHarness · flujo integral', () => {
  before(async () => {
    agent = supertest.agent(app);
    const login = await agent.post('/api/v1/auth/login').send({ email, password });
    assert.equal(login.status, 200);
    assert.equal(login.body.data.email, email);
  });

  test('protege las rutas privadas y valida las credenciales', async () => {
    const anonymous = await request(app).get('/api/v1/proyectos');
    assert.equal(anonymous.status, 401);

    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'ClaveEquivocada!' });
    assert.equal(wrong.status, 401);

    const me = await agent.get('/api/v1/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.data.email, email);
  });

  test('los datos iniciales contienen 10 etapas y 28 actividades actualizadas, sin cifras financieras', async () => {
    const projects = await agent.get('/api/v1/proyectos');
    assert.equal(projects.status, 200);
    const seeded = projects.body.data.find((project) => project.nombre === 'Construcción de vivienda');
    assert.ok(seeded);
    assert.equal(Number(seeded.total_etapas), 10);
    assert.equal(Number(seeded.total_actividades), 28);

    const stages = await agent.get(`/api/v1/proyectos/${seeded.id}/etapas`);
    assert.equal(stages.body.data.length, 10);
    const floorStage = stages.body.data.find((stage) => stage.codigo === '9');
    assert.ok(floorStage);
    const activities = await agent.get(`/api/v1/proyectos/${seeded.id}/actividades`);
    const bathroom = activities.body.data.find((activity) => activity.codigo === '9.3');
    assert.equal(bathroom.nombre, 'Baños');
    assert.equal(bathroom.fecha_inicio, '2027-06-14');
    assert.equal(bathroom.fecha_fin, '2027-07-22');
    assert.equal(Number(bathroom.porcentaje_avance), 0);
    assert.equal(bathroom.estado, 'pendiente');

    const dashboard = await agent.get(`/api/v1/proyectos/${seeded.id}/dashboard`);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.body.data.finanzas.presupuestoTotal, 0);
    assert.equal(dashboard.body.data.finanzas.totalPagado, 0);
  });

  test('crea un proyecto, una etapa y una actividad con duración calculada', async () => {
    const project = await agent.post('/api/v1/proyectos').send({
      nombre: 'Proyecto de prueba integral',
      descripcion: 'Proyecto temporal para validar cálculos.',
      fechaInicio: '2027-09-01',
      fechaFinEstimada: '2027-12-31',
    });
    assert.equal(project.status, 201);
    projectId = project.body.data.id;

    const stage = await agent.post(`/api/v1/proyectos/${projectId}/etapas`).send({
      codigo: '1',
      nombre: 'ETAPA DE PRUEBA',
    });
    assert.equal(stage.status, 201);
    stageId = stage.body.data.id;

    const activity = await agent.post(`/api/v1/etapas/${stageId}/actividades`).send({
      codigo: '1.1',
      nombre: 'Actividad de prueba',
      fechaInicio: '2027-09-01',
      fechaFin: '2027-09-10',
    });
    assert.equal(activity.status, 201);
    activityId = activity.body.data.id;
    assert.equal(activity.body.data.duracion_calendario_dias, 10);
    assert.equal(activity.body.data.duracion_planificada_dias, 10);
    assert.equal(activity.body.data.estado, 'pendiente');

    const invalid = await agent.post(`/api/v1/etapas/${stageId}/actividades`).send({
      codigo: '1.2',
      nombre: 'Fechas inválidas',
      fechaInicio: '2027-09-11',
      fechaFin: '2027-09-01',
    });
    assert.equal(invalid.status, 400);

    const duplicate = await agent.post(`/api/v1/etapas/${stageId}/actividades`).send({
      codigo: '1.1',
      nombre: 'Código duplicado',
    });
    assert.equal(duplicate.status, 409);
  });

  test('registra avance, estado e historial de la actividad', async () => {
    const progress = await agent.patch(`/api/v1/actividades/${activityId}`).send({
      porcentajeAvance: 40,
      estado: 'en_proceso',
      notaAvance: 'Inicio de trabajos',
    });
    assert.equal(progress.status, 200);
    assert.equal(progress.body.data.estado, 'en_proceso');
    assert.equal(Number(progress.body.data.porcentaje_avance), 40);

    const complete = await agent.patch(`/api/v1/actividades/${activityId}`).send({
      porcentajeAvance: 100,
    });
    assert.equal(complete.status, 200);
    assert.equal(complete.body.data.estado, 'completada');
    assert.equal(Number(complete.body.data.porcentaje_avance), 100);

    const history = await agent.get(`/api/v1/actividades/${activityId}/historial`);
    assert.equal(history.status, 200);
    assert.equal(history.body.data.avances.length, 2);
    assert.equal(Number(history.body.data.avances[0].porcentaje_nuevo), 100);
    assert.ok(history.body.data.cambios.length >= 2);
  });

  test('gestiona materiales, compras, pagos parciales y evita duplicidades', async () => {
    const supplier = await agent.post(`/api/v1/proyectos/${projectId}/proveedores`).send({
      nombre: 'Ferretería de prueba',
      nit: '900000000-1',
      telefono: '3000000000',
    });
    assert.equal(supplier.status, 201);
    supplierId = supplier.body.data.id;

    const material = await agent.post(`/api/v1/proyectos/${projectId}/materiales`).send({
      nombre: 'Cemento de prueba',
      unidadMedida: 'bulto',
    });
    assert.equal(material.status, 201);
    materialId = material.body.data.id;

    const line = await agent.post(`/api/v1/actividades/${activityId}/materiales`).send({
      materialId,
      cantidadPresupuestada: 10,
      precioUnitarioPresupuestado: 25000,
    });
    assert.equal(line.status, 201);
    lineId = line.body.data.id;
    assert.equal(line.body.data.valor_presupuestado, '250000.00');

    const firstPurchase = await agent.post(`/api/v1/actividad-materiales/${lineId}/compras`).send({
      fechaCompra: '2027-09-01',
      cantidad: 4,
      precioUnitario: 26000,
      proveedorId: supplierId,
      numeroFactura: 'F-001',
      pago: { fecha: '2027-09-01', valor: 50000, metodoPago: 'transferencia', numeroComprobante: 'TR-1' },
    });
    assert.equal(firstPurchase.status, 201);
    assert.equal(firstPurchase.body.data.valor_real, '104000.00');
    assert.equal(firstPurchase.body.data.pagado, '50000.00');
    assert.equal(firstPurchase.body.data.por_pagar, '54000.00');
    purchaseOneId = firstPurchase.body.data.compras[0].id;

    const secondPurchase = await agent.post(`/api/v1/actividad-materiales/${lineId}/compras`).send({
      fechaCompra: '2027-09-02',
      cantidad: 2,
      precioUnitario: 27000,
      proveedorId: supplierId,
      numeroFactura: 'F-002',
    });
    assert.equal(secondPurchase.status, 201);
    assert.equal(secondPurchase.body.data.valor_real, '158000.00');
    assert.equal(secondPurchase.body.data.pagado, '50000.00');
    assert.equal(secondPurchase.body.data.compras.length, 2);
    purchaseTwoId = secondPurchase.body.data.compras.find((purchase) => purchase.numero_factura === 'F-002').id;

    const partial = await agent.post(`/api/v1/compras-materiales/${purchaseTwoId}/pagos`).send({
      fecha: '2027-09-03',
      valor: 10000,
      metodoPago: 'efectivo',
    });
    assert.equal(partial.status, 201);
    assert.equal(partial.body.data.pagado, '60000.00');

    const overpay = await agent.post(`/api/v1/compras-materiales/${purchaseTwoId}/pagos`).send({
      fecha: '2027-09-03',
      valor: 100000,
      metodoPago: 'efectivo',
    });
    assert.equal(overpay.status, 400);

    const remaining = await agent.post(`/api/v1/compras-materiales/${purchaseOneId}/pagos`).send({
      fecha: '2027-09-04',
      valor: 54000,
      metodoPago: 'transferencia',
    });
    assert.equal(remaining.status, 201);
    assert.equal(remaining.body.data.pagado, '114000.00');
    assert.equal(remaining.body.data.por_pagar, '44000.00');

    const lowerTotal = await agent.patch(`/api/v1/compras-materiales/${purchaseOneId}`).send({
      cantidad: 3,
      proveedorId: supplierId,
    });
    assert.equal(lowerTotal.status, 409);

    const annulWithPayments = await agent.post(`/api/v1/compras-materiales/${purchaseOneId}/anular`).send({});
    assert.equal(annulWithPayments.status, 409);

    const deleteLine = await agent.delete(`/api/v1/actividad-materiales/${lineId}`);
    assert.equal(deleteLine.status, 409);
  });

  test('gestiona mano de obra, pagos parciales y saldos', async () => {
    const labor = await agent.post(`/api/v1/actividades/${activityId}/mano-obra`).send({
      descripcion: 'Cuadrilla de prueba',
      responsable: 'Contratista de prueba',
      valorPresupuestado: 300000,
      valorComprometido: 350000,
    });
    assert.equal(labor.status, 201);
    laborId = labor.body.data.id;
    assert.equal(labor.body.data.estado_pago, 'pendiente');
    assert.equal(labor.body.data.saldo_pendiente, '350000.00');

    const firstPayment = await agent.post(`/api/v1/mano-obra/${laborId}/pagos`).send({
      fecha: '2027-09-05',
      valor: 100000,
      metodoPago: 'transferencia',
    });
    assert.equal(firstPayment.status, 201);
    assert.equal(firstPayment.body.data.estado_pago, 'parcial');
    assert.equal(firstPayment.body.data.pagado, '100000.00');

    const secondPayment = await agent.post(`/api/v1/mano-obra/${laborId}/pagos`).send({
      fecha: '2027-09-06',
      valor: 50000,
      metodoPago: 'efectivo',
    });
    assert.equal(secondPayment.status, 201);
    assert.equal(secondPayment.body.data.pagado, '150000.00');
    assert.equal(secondPayment.body.data.saldo_pendiente, '200000.00');

    const overpay = await agent.post(`/api/v1/mano-obra/${laborId}/pagos`).send({
      fecha: '2027-09-07',
      valor: 250000,
      metodoPago: 'efectivo',
    });
    assert.equal(overpay.status, 400);

    const reduceCommitment = await agent.patch(`/api/v1/mano-obra/${laborId}`).send({
      valorComprometido: 100000,
    });
    assert.equal(reduceCommitment.status, 409);

    const deleteLabor = await agent.delete(`/api/v1/mano-obra/${laborId}`);
    assert.equal(deleteLabor.status, 409);
  });

  test('gestiona gastos generales y calcula todos los indicadores del dashboard', async () => {
    const budgetItem = await agent.post(`/api/v1/proyectos/${projectId}/presupuesto-partidas`).send({
      tipo: 'imprevisto',
      categoria: 'Imprevistos',
      descripcion: 'Reserva de prueba',
      valorPresupuestado: 50000,
    });
    assert.equal(budgetItem.status, 201);
    budgetItemId = budgetItem.body.data.id;

    const manual = await agent.post(`/api/v1/proyectos/${projectId}/gastos`).send({
      fecha: '2027-09-08',
      descripcion: 'Flete de prueba',
      categoria: 'Transporte',
      tipo: 'transporte',
      actividadId: activityId,
      valor: 30000,
      proveedorId: supplierId,
      metodoPago: 'efectivo',
      numeroComprobante: 'FL-1',
    });
    assert.equal(manual.status, 201);
    assert.equal(manual.body.data.origen, 'manual');

    const invalidManual = await agent.post(`/api/v1/proyectos/${projectId}/gastos`).send({
      fecha: '2027-09-08',
      descripcion: 'Intento de duplicar material',
      categoria: 'Materiales',
      tipo: 'material',
      valor: 1000,
      beneficiario: 'Alguien',
      metodoPago: 'efectivo',
    });
    assert.equal(invalidManual.status, 400);

    const dashboard = await agent.get(`/api/v1/proyectos/${projectId}/dashboard`);
    assert.equal(dashboard.status, 200);
    const f = dashboard.body.data.finanzas;
    assert.equal(f.presupuestoMateriales, 250000);
    assert.equal(f.presupuestoManoObra, 300000);
    // Una partida general legada no forma parte del presupuesto de obra:
    // el presupuesto se construye con materiales + mano de obra de las actividades.
    assert.equal(f.presupuestoOtros, 0);
    assert.equal(f.presupuestoTotal, 550000);
    assert.equal(f.materialesComprometidos, 158000);
    assert.equal(f.materialesPagados, 114000);
    assert.equal(f.materialesPorPagar, 44000);
    assert.equal(f.manoObraComprometida, 350000);
    assert.equal(f.manoObraPagada, 150000);
    assert.equal(f.manoObraPorPagar, 200000);
    assert.equal(f.otrosGastos, 30000);
    assert.equal(f.totalEjecutado, 538000);
    assert.equal(f.totalPagado, 294000);
    assert.equal(f.porPagar, 244000);
    assert.equal(f.saldoDisponible, 12000);
    assert.equal(f.variacionPresupuestal, -12000);
    assert.equal(dashboard.body.data.avance.porcentajeGeneral, 100);

    const stages = await agent.get(`/api/v1/proyectos/${projectId}/etapas`);
    assert.equal(stages.status, 200);
    assert.equal(Number(stages.body.data[0].presupuesto_materiales), 250000);
    assert.equal(Number(stages.body.data[0].presupuesto_mano_obra), 300000);
    assert.equal(Number(stages.body.data[0].presupuesto_total), 550000);
    const activitiesForBudget = await agent.get(`/api/v1/proyectos/${projectId}/actividades`);
    const sumActivityBudgets = activitiesForBudget.body.data.reduce(
      (sum, activity) =>
        sum + Number(activity.presupuesto_materiales) + Number(activity.presupuesto_mano_obra),
      0,
    );
    assert.equal(sumActivityBudgets, Number(stages.body.data[0].presupuesto_total));

    const expenses = await agent.get(`/api/v1/proyectos/${projectId}/gastos`);
    assert.equal(expenses.status, 200);
    // 3 pagos de material + 2 pagos de mano de obra + 1 gasto general.
    assert.equal(expenses.body.data.length, 6);
    const manualExpense = expenses.body.data.find((expense) => expense.origen === 'manual');
    assert.ok(manualExpense);

    const annul = await agent.post(`/api/v1/gastos/${manualExpense.id}/anular`).send({ motivo: 'Prueba de anulación' });
    assert.equal(annul.status, 200);

    const dashboardAfter = await agent.get(`/api/v1/proyectos/${projectId}/dashboard`);
    const fa = dashboardAfter.body.data.finanzas;
    assert.equal(fa.otrosGastos, 0);
    assert.equal(fa.totalEjecutado, 508000);
    assert.equal(fa.totalPagado, 264000);
    assert.equal(fa.porPagar, 244000);
    assert.equal(fa.saldoDisponible, 42000);
    assert.equal(fa.variacionPresupuestal, -42000);
  });

  test('adjunta y descarga un soporte documental con control de tipo', async () => {
    const upload = await agent
      .post('/api/v1/documentos')
      .field('proyectoId', String(projectId))
      .field('actividadId', String(activityId))
      .field('descripcion', 'Soporte de prueba')
      .attach('archivo', Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n'), {
        filename: 'soporte.pdf',
        contentType: 'application/pdf',
      });
    assert.equal(upload.status, 201);
    assert.equal(upload.body.data.mime_type, 'application/pdf');

    const download = await agent.get(`/api/v1/documentos/${upload.body.data.id}/archivo`);
    assert.equal(download.status, 200);
    assert.match(download.headers['content-type'], /application\/pdf/);
    assert.match(download.body.toString('utf8'), /%PDF-1\.4/);

    const invalid = await agent
      .post('/api/v1/documentos')
      .field('proyectoId', String(projectId))
      .field('actividadId', String(activityId))
      .attach('archivo', Buffer.from('esto no es un pdf'), {
        filename: 'falso.pdf',
        contentType: 'application/pdf',
      });
    assert.equal(invalid.status, 400);
  });

  test('elimina una actividad de forma lógica sin borrar su historial financiero', async () => {
    const removed = await agent.delete(`/api/v1/actividades/${activityId}`);
    assert.equal(removed.status, 200);
    assert.equal(removed.body.data.historial_conservado, true);

    const detail = await agent.get(`/api/v1/actividades/${activityId}`);
    assert.equal(detail.status, 404);

    const history = await agent.get(`/api/v1/actividades/${activityId}/historial`);
    assert.equal(history.status, 200);
    assert.ok(history.body.data.cambios.length >= 3);

    const list = await agent.get(`/api/v1/proyectos/${projectId}/actividades`);
    assert.equal(list.body.data.length, 0);

    // El presupuesto de la actividad archivada sale de la base vigente, pero
    // las compras, compromisos y pagos históricos siguen contando.
    const dashboard = await agent.get(`/api/v1/proyectos/${projectId}/dashboard`);
    const f = dashboard.body.data.finanzas;
    assert.equal(f.presupuestoMateriales, 0);
    assert.equal(f.presupuestoManoObra, 0);
    assert.equal(f.presupuestoOtros, 0);
    assert.equal(f.presupuestoTotal, 0);
    assert.equal(f.materialesComprometidos, 158000);
    assert.equal(f.manoObraComprometida, 350000);
    assert.equal(f.totalEjecutado, 508000);

    const budgetItem = await agent.delete(`/api/v1/presupuesto-partidas/${budgetItemId}`);
    assert.equal(budgetItem.status, 200);
  });

  test('cambia la contraseña y cierra la sesión', async () => {
    const changed = await agent.post('/api/v1/auth/change-password').send({
      actual: password,
      nueva: 'NuevaClaveSegura2027!',
    });
    assert.equal(changed.status, 200);

    const logout = await agent.post('/api/v1/auth/logout').send({});
    assert.equal(logout.status, 200);
    const afterLogout = await agent.get('/api/v1/auth/me');
    assert.equal(afterLogout.status, 401);
  });
});

after(async () => {
  await pool.end().catch(() => {});
  let connection;
  try {
    connection = await adminConnection();
    await connection.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  } finally {
    await connection?.end().catch(() => {});
  }
});
