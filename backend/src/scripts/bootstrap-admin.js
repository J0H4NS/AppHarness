import { pool } from '../db/pool.js';
import { hashPassword } from '../lib/password.js';

// Crea el primer administrador en un despliegue nuevo. Si ya existe cualquier
// usuario, no modifica nada: así un redeploy no reinicia la contraseña.
async function main() {
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM usuarios');
  if (Number(rows[0].total) > 0) {
    console.log('Ya existen usuarios. No se crea ni modifica el administrador.');
    return;
  }

  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = (process.env.ADMIN_NAME || 'Administrador').trim() || 'Administrador';

  if (!email || !password) {
    throw new Error(
      'No hay usuarios y faltan ADMIN_EMAIL y ADMIN_PASSWORD. Configúralos en el entorno para crear el primer administrador.',
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('ADMIN_EMAIL no tiene un formato válido.');
  }
  if (password.length < 10) {
    throw new Error('ADMIN_PASSWORD debe tener al menos 10 caracteres.');
  }

  const hash = await hashPassword(password);
  await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, activo) VALUES (?, ?, ?, 'admin', 1)`,
    [name.slice(0, 120), email, hash],
  );
  console.log(`Primer administrador creado: ${email}`);
}

main()
  .catch((error) => {
    console.error(`No se pudo preparar el administrador: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
