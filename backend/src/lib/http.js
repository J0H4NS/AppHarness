import { z } from 'zod';

export class ApiError extends Error {
  constructor(status, message, code = 'ERROR', details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const asyncRoute = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export function parseId(value, label = 'id') {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new ApiError(400, `El ${label} no es válido.`, 'ID_INVALIDO');
  }
  return parsed;
}

export function ok(res, data, status = 200) {
  return res.status(status).json({ data });
}

const isValidIsoDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

export const isoDate = z
  .string({ invalid_type_error: 'La fecha debe tener el formato AAAA-MM-DD.' })
  .refine(isValidIsoDate, 'La fecha debe ser válida y tener el formato AAAA-MM-DD.');

export const optionalIsoDate = z
  .union([isoDate, z.literal(''), z.null()])
  .optional()
  .transform((value) => (value === '' || value === undefined ? null : value));

const MAX_MONEY = 999_999_999_999.99;
const MAX_QUANTITY = 9_999_999_999_999.999;

export const money = z.coerce
  .number({ invalid_type_error: 'El valor debe ser numérico.' })
  .finite('El valor debe ser finito.')
  .min(0, 'El valor no puede ser negativo.')
  .max(MAX_MONEY, 'El valor es demasiado grande.')
  .transform((value) => value.toFixed(2));

export const positiveMoney = z.coerce
  .number({ invalid_type_error: 'El valor debe ser numérico.' })
  .finite('El valor debe ser finito.')
  .gt(0, 'El valor debe ser mayor que cero.')
  .max(MAX_MONEY, 'El valor es demasiado grande.')
  .transform((value) => value.toFixed(2));

export const quantity = z.coerce
  .number({ invalid_type_error: 'La cantidad debe ser numérica.' })
  .finite('La cantidad debe ser finita.')
  .min(0, 'La cantidad no puede ser negativa.')
  .max(MAX_QUANTITY, 'La cantidad es demasiado grande.')
  .transform((value) => value.toFixed(3));

export const positiveQuantity = z.coerce
  .number({ invalid_type_error: 'La cantidad debe ser numérica.' })
  .finite('La cantidad debe ser finita.')
  .gt(0, 'La cantidad debe ser mayor que cero.')
  .max(MAX_QUANTITY, 'La cantidad es demasiado grande.')
  .transform((value) => value.toFixed(3));

export const percentage = z.coerce
  .number({ invalid_type_error: 'El porcentaje debe ser numérico.' })
  .finite('El porcentaje debe ser finito.')
  .min(0, 'El porcentaje no puede ser negativo.')
  .max(100, 'El porcentaje no puede superar 100.')
  .transform((value) => value.toFixed(2));

export const trimmed = (max, label = 'El campo') =>
  z
    .string({ invalid_type_error: `${label} debe ser texto.` })
    .trim()
    .min(1, `${label} es obligatorio.`)
    .max(max, `${label} no puede superar ${max} caracteres.`);

export const optionalText = (max, label = 'El campo') =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined || value === null) return null;
      const clean = value.trim();
      if (clean.length > max) {
        throw new z.ZodError([
          {
            code: z.ZodIssueCode.too_big,
            maximum: max,
            inclusive: true,
            type: 'string',
            path: [label],
            message: `${label} no puede superar ${max} caracteres.`,
          },
        ]);
      }
      return clean || null;
    });

export const optionalId = z
  .union([z.coerce.number().int().positive(), z.literal(''), z.null()])
  .optional()
  .transform((value) => (value === '' || value === undefined || value === null ? null : Number(value)));

export const booleanFlag = z.preprocess((value) => {
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return value;
}, z.boolean());

export function schemaError(error) {
  const details = error.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
  return new ApiError(400, 'Revisa los datos del formulario.', 'VALIDACION', details);
}

export function parseBody(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) throw schemaError(result.error);
  return result.data;
}

export function parseQuery(schema, query) {
  const result = schema.safeParse(query);
  if (!result.success) throw schemaError(result.error);
  return result.data;
}

export function calendarDays(start, end) {
  if (!start || !end) return null;
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return null;
  return Math.floor((endDate - startDate) / 86_400_000) + 1;
}

export function todayInTimeZone(timeZone = 'America/Bogota') {
  // en-CA produce el formato ISO AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
