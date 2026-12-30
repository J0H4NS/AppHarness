import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { ApiError, asyncRoute, ok, parseBody, trimmed } from '../lib/http.js';
import { verifyPassword, hashPassword } from '../lib/password.js';
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  requireAuth,
  sessionTokenHash,
} from '../middleware/auth.js';
import { writeAudit } from '../lib/audit.js';
import { one, execute } from '../lib/db-helpers.js';
import rateLimit from 'express-rate-limit';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: {
      code: 'DEMASIADOS_INTENTOS',
      message: 'Demasiados intentos de inicio de sesión. Espera unos minutos.',
    },
  },
});

const loginSchema = z.object({
  email: z.string().trim().email('El correo no es válido.').max(190),
  password: z.string().min(1, 'La contraseña es obligatoria.').max(200),
});

const passwordSchema = z.object({
  actual: z.string().min(1, 'La contraseña actual es obligatoria.'),
  nueva: z
    .string()
    .min(10, 'La nueva contraseña debe tener al menos 10 caracteres.')
    .max(200),
});

authRouter.post(
  '/login',
  loginLimiter,
  asyncRoute(async (req, res) => {
    const { email, password } = parseBody(loginSchema, req.body);
    const user = await one(
      pool,
      'SELECT id, nombre, email, rol, password_hash, activo FROM usuarios WHERE email = ? LIMIT 1',
      [email.toLowerCase()],
    );

    const valid = user && user.activo ? await verifyPassword(password, user.password_hash) : false;
    if (!valid) {
      throw new ApiError(401, 'Correo o contraseña incorrectos.', 'CREDENCIALES_INVALIDAS');
    }

    await pool.query('DELETE FROM sesiones WHERE expira_en <= CURRENT_TIMESTAMP(6)');
    await createSession(user.id, req, res);
    return ok(res, { id: user.id, nombre: user.nombre, email: user.email, rol: user.rol });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => ok(res, req.user)),
);

authRouter.post(
  '/logout',
  requireAuth,
  asyncRoute(async (req, res) => {
    await destroySession(req, res);
    return ok(res, { cerrada: true });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { actual, nueva } = parseBody(passwordSchema, req.body);
    const user = await one(pool, 'SELECT id, password_hash FROM usuarios WHERE id = ?', [req.user.id]);
    if (!user || !(await verifyPassword(actual, user.password_hash))) {
      throw new ApiError(400, 'La contraseña actual no es correcta.', 'PASSWORD_ACTUAL_INVALIDA');
    }

    const hash = await hashPassword(nueva);
    await execute(pool, 'UPDATE usuarios SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
    await execute(pool, 'DELETE FROM sesiones WHERE usuario_id = ? AND id <> ?', [
      req.user.id,
      req.sessionHash,
    ]);
    await writeAudit(pool, {
      entidad: 'usuario',
      entidadId: req.user.id,
      accion: 'cambiar_password',
      descripcion: 'Cambio de contraseña',
      usuarioId: req.user.id,
    });
    return ok(res, { actualizada: true });
  }),
);

export { SESSION_COOKIE, sessionTokenHash };
