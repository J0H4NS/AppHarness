import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { hashPassword } from '../lib/password.js';

async function main() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = (process.env.ADMIN_NAME || 'Administrador').trim();

  if (!email || !password) {
    console.error(
      'Uso: defina ADMIN_EMAIL y ADMIN_PASSWORD en el entorno y ejecute pnpm admin:create.',
    );
    process.exitCode = 1;
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('ADMIN_EMAIL no tiene un formato válido.');
    process.exitCode = 1;
    return;
  }
  if (password.length < 10) {
    console.error('ADMIN_PASSWORD debe tener al menos 10 caracteres.');
    process.exitCode = 1;
    return;
  }

  const hash = await hashPassword(password);
  await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, activo)
     VALUES (?, ?, ?, 'admin', 1)
     ON DUPLICATE KEY UPDATE nombre = VALUES(nombre), password_hash = VALUES(password_hash), activo = 1`,
    [name.slice(0, 120), email, hash],
  );
  console.log(`Administrador listo: ${email}`);
}

main()
  .catch((error) => {
    console.error(`No se pudo crear el administrador: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
