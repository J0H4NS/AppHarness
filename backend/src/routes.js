import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { pool } from './db/pool.js';
import { requireAuth } from './middleware/auth.js';
import { authRouter } from './modules/auth.js';
import { projectsRouter } from './modules/projects.js';
import { stagesRouter } from './modules/stages.js';
import { activitiesRouter } from './modules/activities.js';
import { materialsRouter } from './modules/materials.js';
import { laborRouter } from './modules/labor.js';
import { expensesRouter } from './modules/expenses.js';
import { dashboardRouter } from './modules/dashboard.js';
import { documentsRouter } from './modules/documents.js';
import { ApiError, asyncRoute, ok } from './lib/http.js';

export const apiRouter = Router();

apiRouter.get(
  '/health',
  asyncRoute(async (_req, res) => {
    await pool.query('SELECT 1');
    return ok(res, { estado: 'ok', servicio: 'appharness-api', timestamp: new Date().toISOString() });
  }),
);

// Autenticación: /login es público; el resto de rutas del router exige sesión.
apiRouter.use('/auth', authRouter);

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1500,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    error: { code: 'DEMASIADAS_SOLICITUDES', message: 'Demasiadas solicitudes. Espera unos minutos.' },
  },
});

apiRouter.use(requireAuth);
apiRouter.use(generalLimiter);
apiRouter.use(projectsRouter);
apiRouter.use(stagesRouter);
apiRouter.use(activitiesRouter);
apiRouter.use(materialsRouter);
apiRouter.use(laborRouter);
apiRouter.use(expensesRouter);
apiRouter.use(dashboardRouter);
apiRouter.use(documentsRouter);

apiRouter.use((_req, _res, next) => {
  next(new ApiError(404, 'Ruta de API no encontrada.', 'RUTA_NO_ENCONTRADA'));
});
