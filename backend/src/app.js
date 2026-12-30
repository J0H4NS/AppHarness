import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { env, frontendDir } from './config/env.js';
import { apiRouter } from './routes.js';
import { errorHandler } from './middleware/errors.js';
import { requireSameOrigin } from './middleware/auth.js';

export const app = express();

if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}
app.disable('x-powered-by');

app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());

app.use(
  '/api/v1',
  (req, _res, next) => {
    // En desarrollo permitimos llamadas locales sin Origin (curl, pruebas);
    // si el navegador envía Origin, se valida contra APP_ORIGIN.
    if (process.env.DISABLE_ORIGIN_CHECK === 'true') return next();
    return requireSameOrigin(req, _res, next);
  },
  apiRouter,
);

app.use(
  express.static(frontendDir, {
    index: false,
    etag: true,
    maxAge: 0,
    setHeaders: (res, filePath) => {
      if (filePath.includes(`${path.sep}vendor${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      } else {
        // La SPA y su lógica deben revalidarse después de cada despliegue.
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }),
);

app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.join(frontendDir, 'index.html'));
  }
  return next();
});

app.use(errorHandler);
