export async function writeAudit(
  connection,
  {
    proyectoId = null,
    entidad,
    entidadId = null,
    accion,
    descripcion = null,
    antes = null,
    despues = null,
    usuarioId = null,
  },
) {
  await connection.query(
    `INSERT INTO auditoria
      (proyecto_id, entidad, entidad_id, accion, descripcion, datos_antes, datos_despues, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      proyectoId,
      entidad,
      entidadId,
      accion,
      descripcion,
      antes == null ? null : JSON.stringify(antes),
      despues == null ? null : JSON.stringify(despues),
      usuarioId,
    ],
  );
}
