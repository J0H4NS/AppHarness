export async function one(db, sql, params = []) {
  const [rows] = await db.query(sql, params);
  return rows[0] ?? null;
}

export async function many(db, sql, params = []) {
  const [rows] = await db.query(sql, params);
  return rows;
}

export async function execute(db, sql, params = []) {
  const [result] = await db.query(sql, params);
  return result;
}

export async function requireRow(db, sql, params, notFoundMessage) {
  const row = await one(db, sql, params);
  if (!row) {
    const { ApiError } = await import('./http.js');
    throw new ApiError(404, notFoundMessage, 'NO_ENCONTRADO');
  }
  return row;
}
