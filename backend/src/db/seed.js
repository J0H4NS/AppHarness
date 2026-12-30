import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { databaseDir } from '../config/env.js';
import { pool, withTransaction } from './pool.js';

const seedFile = path.join(databaseDir, 'seeds', '001_datos_iniciales.json');

export async function runSeed({ silent = false } = {}) {
  const log = (...args) => {
    if (!silent) console.log(...args);
  };
  const seed = JSON.parse(await fs.readFile(seedFile, 'utf8'));

  return withTransaction(async (connection) => {
    const [projectRows] = await connection.query('SELECT id FROM proyectos WHERE nombre = ?', [
      seed.proyecto.nombre,
    ]);
    let projectId;

    if (projectRows.length) {
      projectId = projectRows[0].id;
      log(`Proyecto existente: ${seed.proyecto.nombre} (id ${projectId}).`);
    } else {
      const [inserted] = await connection.query(
        `INSERT INTO proyectos
          (nombre, descripcion, moneda, fecha_inicio, fecha_fin_estimada)
         VALUES (?, ?, ?, ?, ?)`,
        [
          seed.proyecto.nombre,
          seed.proyecto.descripcion,
          seed.proyecto.moneda,
          seed.proyecto.fechaInicio,
          seed.proyecto.fechaFinEstimada,
        ],
      );
      projectId = inserted.insertId;
      log(`Proyecto creado: ${seed.proyecto.nombre} (id ${projectId}).`);
    }

    const summary = { projectId, etapasCreadas: 0, actividadesCreadas: 0 };

    for (const [stageIndex, stage] of seed.etapas.entries()) {
      const [stageRows] = await connection.query(
        'SELECT id FROM etapas WHERE proyecto_id = ? AND codigo = ?',
        [projectId, stage.codigo],
      );
      let stageId;

      if (stageRows.length) {
        stageId = stageRows[0].id;
      } else {
        const [inserted] = await connection.query(
          `INSERT INTO etapas (proyecto_id, codigo, nombre, orden)
           VALUES (?, ?, ?, ?)`,
          [projectId, stage.codigo, stage.nombre, stageIndex + 1],
        );
        stageId = inserted.insertId;
        summary.etapasCreadas += 1;
      }

      for (const [activityIndex, activity] of stage.actividades.entries()) {
        const [activityRows] = await connection.query(
          'SELECT id FROM actividades WHERE etapa_id = ? AND codigo = ?',
          [stageId, activity.codigo],
        );
        if (activityRows.length) continue;

        await connection.query(
          `INSERT INTO actividades
            (etapa_id, codigo, nombre, fecha_inicio, fecha_fin,
             duracion_planificada_dias, estado, porcentaje_avance, orden)
           VALUES (?, ?, ?, ?, ?, ?, 'pendiente', 0, ?)`,
          [
            stageId,
            activity.codigo,
            activity.nombre,
            activity.fechaInicio,
            activity.fechaFin,
            activity.duracionPlanificadaDias,
            activityIndex + 1,
          ],
        );
        summary.actividadesCreadas += 1;
      }
    }

    log(
      `Datos iniciales listos. Etapas nuevas: ${summary.etapasCreadas}; actividades nuevas: ${summary.actividadesCreadas}.`,
    );
    return summary;
  });
}

const isEntryPoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  runSeed()
    .then(() => pool.end())
    .catch(async (error) => {
      console.error(error.message);
      await pool.end().catch(() => {});
      process.exitCode = 1;
    });
}
