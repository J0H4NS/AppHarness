import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { databaseDir, env, sslConfig } from '../config/env.js';

const migrationsDir = path.join(databaseDir, 'migrations');

function baseConnectionOptions(database) {
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    ssl: sslConfig,
    multipleStatements: true,
  };
}

export async function runMigrations({ silent = false } = {}) {
  const log = (...args) => {
    if (!silent) console.log(...args);
  };

  let connection;
  try {
    connection = await mysql.createConnection(baseConnectionOptions(undefined));
  } catch (error) {
    throw new Error(
      `No se pudo conectar a MySQL (${env.DB_HOST}:${env.DB_PORT}): ${error.message}`,
    );
  }

  try {
    if (env.DB_CREATE) {
      await connection.query(
        `CREATE DATABASE IF NOT EXISTS \`${env.DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      );
    }
    await connection.query(`USE \`${env.DB_NAME}\``);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) NOT NULL,
        applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [appliedRows] = await connection.query('SELECT version FROM schema_migrations');
    const applied = new Set(appliedRows.map((row) => row.version));
    const files = (await fs.readdir(migrationsDir))
      .filter((file) => file.endsWith('.sql'))
      .sort();

    const newlyApplied = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      log(`Aplicando migración ${file}...`);
      try {
        await connection.query(sql);
        await connection.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
      } catch (error) {
        throw new Error(`Falló la migración ${file}: ${error.message}`);
      }
      newlyApplied.push(file);
    }

    log(
      newlyApplied.length
        ? `Migraciones aplicadas: ${newlyApplied.join(', ')}`
        : 'La base de datos ya está actualizada.',
    );
    return newlyApplied;
  } finally {
    await connection.end();
  }
}

const isEntryPoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  runMigrations().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
