import { createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { ApiError } from '../lib/http.js';

export const SESSION_COOKIE = 'appharness_session';
export const sessionTtlMs = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;

export function sessionTokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
  };
}

export async function createSession(userId, req, res) {
  const token = randomBytes(32).toString('base64url');
  const hash = sessionTokenHash(token);
  const expires = new Date(Date.now() + sessionTtlMs);

  await pool.query(
    'INSERT INTO sesiones (id, usuario_id, expira_en, ip, user_agent) VALUES (?, ?, ?, ?, ?)',
    [
      hash,
      userId,
      expires,
      String(req.ip || '').slice(0, 64) || null,
      String(req.get('user-agent') || '').slice(0, 255) || null,
    ],
  );
  await pool.query('UPDATE usuarios SET ultimo_acceso = CURRENT_TIMESTAMP(6) WHERE id = ?', [
    userId,
  ]);

  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: sessionTtlMs });
}

export async function destroySession(req, res) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    await pool.query('DELETE FROM sesiones WHERE id = ?', [sessionTokenHash(token)]);
  }
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new ApiError(401, 'Debes iniciar sesión.', 'NO_AUTENTICADO');

    const hash = sessionTokenHash(token);
    const [rows] = await pool.query(
      `SELECT s.id AS sesion_id, s.expira_en, u.id, u.nombre, u.email, u.rol
       FROM sesiones s
       JOIN usuarios u ON u.id = s.usuario_id
       WHERE s.id = ? AND s.expira_en > CURRENT_TIMESTAMP(6) AND u.activo = 1
       LIMIT 1`,
      [hash],
    );
    if (!rows.length) {
      res.clearCookie(SESSION_COOKIE, cookieOptions());
      throw new ApiError(401, 'La sesión venció. Inicia sesión nuevamente.', 'NO_AUTENTICADO');
    }
    req.user = {
      id: rows[0].id,
      nombre: rows[0].nombre,
      email: rows[0].email,
      rol: rows[0].rol,
    };
    req.sessionHash = hash;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireSameOrigin(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next();
  if (origin === env.APP_ORIGIN) return next();

  // En desarrollo el mismo servidor puede abrirse como localhost o 127.0.0.1.
  // En producción solo se acepta APP_ORIGIN (el dominio público configurado).
  if (env.NODE_ENV !== 'production') {
    try {
      if (new URL(origin).host === req.get('host')) return next();
    } catch {
      // Un Origin malformado se rechaza abajo.
    }
  }

  return next(
    new ApiError(403, 'Origen de la solicitud no permitido.', 'ORIGEN_NO_PERMITIDO'),
  );
}
