import { ApiError } from '../lib/http.js';

export function notFoundApi(req, _res, next) {
  next(new ApiError(404, `Ruta no encontrada: ${req.method} ${req.originalUrl}`, 'RUTA_NO_ENCONTRADA'));
}

// Express reconoce los manejadores de error por su aridad (4 argumentos).
// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, _next) {
  let status = 500;
  let code = 'ERROR_INTERNO';
  let message = 'Ocurrió un error inesperado. Intenta nuevamente.';
  let details;

  if (error instanceof ApiError) {
    status = error.status;
    code = error.code;
    message = error.message;
    details = error.details;
  } else if (error?.type === 'entity.too.large') {
    status = 413;
    code = 'ARCHIVO_DEMASIADO_GRANDE';
    message = 'La solicitud es demasiado grande.';
  } else if (error?.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    code = 'ARCHIVO_DEMASIADO_GRANDE';
    message = 'El archivo supera el tamaño máximo permitido.';
  } else if (error?.code === 'LIMIT_UNEXPECTED_FILE') {
    status = 400;
    code = 'ARCHIVO_INVALIDO';
    message = 'El campo del archivo no es válido.';
  } else if (error?.type === 'entity.parse.failed' || (error instanceof SyntaxError && error?.status === 400)) {
    status = 400;
    code = 'JSON_INVALIDO';
    message = 'El cuerpo de la solicitud no es un JSON válido.';
  } else if (error?.code === 'ER_DUP_ENTRY') {
    status = 409;
    code = 'REGISTRO_DUPLICADO';
    message = 'Ya existe un registro con esos datos.';
  } else if (error?.code === 'ER_ROW_IS_REFERENCED_2' || error?.code === 'ER_ROW_IS_REFERENCED') {
    status = 409;
    code = 'REGISTRO_EN_USO';
    message = 'No se puede eliminar porque tiene información relacionada.';
  } else if (error?.code === 'ER_NO_REFERENCED_ROW_2' || error?.code === 'ER_NO_REFERENCED_ROW') {
    status = 400;
    code = 'REFERENCIA_INVALIDA';
    message = 'Uno de los registros relacionados no existe.';
  } else if (
    error?.code === 'ER_CHECK_CONSTRAINT_VIOLATED' ||
    error?.errno === 3819 ||
    error?.errno === 4025
  ) {
    status = 400;
    code = 'REGLA_INCUMPLIDA';
    message = 'Los datos no cumplen una regla de integridad.';
  } else if (error?.code === 'ECONNREFUSED' || error?.code === 'ETIMEDOUT') {
    status = 503;
    code = 'BASE_DATOS_NO_DISPONIBLE';
    message = 'La base de datos no está disponible en este momento.';
  }

  if (status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, error);
  }

  const payload = { error: { code, message } };
  if (details) payload.error.details = details;
  if (envExposeStack()) payload.error.stack = error?.stack;
  res.status(status).json(payload);
}

function envExposeStack() {
  return process.env.NODE_ENV === 'development' && process.env.EXPOSE_ERROR_STACK === 'true';
}
