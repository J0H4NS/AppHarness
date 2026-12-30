# Modelo de datos

El esquema se define en [database/migrations/001_esquema_inicial.sql](../database/migrations/001_esquema_inicial.sql). Es relacional, normalizado y compatible con MySQL 8+ y TiDB Cloud Starter.

## Diagrama lógico

```mermaid
erDiagram
  PROYECTOS ||--o{ ETAPAS : contiene
  ETAPAS ||--o{ ACTIVIDADES : agrupa
  ACTIVIDADES ||--o{ HISTORIAL_AVANCES : registra
  ACTIVIDADES ||--o{ ACTIVIDAD_MATERIALES : presupuesta
  MATERIALES ||--o{ ACTIVIDAD_MATERIALES : se_usa_en
  ACTIVIDAD_MATERIALES ||--o{ COMPRAS_MATERIALES : compra
  PROVEEDORES ||--o{ COMPRAS_MATERIALES : vende
  ACTIVIDADES ||--o{ MANO_OBRA : contrata
  MANO_OBRA ||--o{ PAGOS_MANO_OBRA : paga
  GASTOS ||--o| PAGOS_MANO_OBRA : respalda
  COMPRAS_MATERIALES ||--o{ GASTOS : paga
  PROYECTOS ||--o{ GASTOS : registra
  ACTIVIDADES ||--o{ GASTOS : imputa
  PROVEEDORES ||--o{ GASTOS : cobra
  ACTIVIDADES ||--o{ DOCUMENTOS : adjunta
  GASTOS ||--o{ DOCUMENTOS : soporta
  COMPRAS_MATERIALES ||--o{ DOCUMENTOS : soporta
  DOCUMENTOS ||--|| DOCUMENTO_ARCHIVOS : contiene
  PROYECTOS ||--o{ PRESUPUESTO_PARTIDAS : planifica
  PROYECTOS ||--o{ MATERIALES : cataloga
  PROYECTOS ||--o{ PROVEEDORES : registra
  USUARIOS ||--o{ SESIONES : abre
  AUDITORIA }o--|| USUARIOS : firma
```

## Tablas

### Acceso y auditoría

| Tabla | Campos clave | Notas |
|---|---|---|
| `usuarios` | `id`, `nombre`, `email`, `password_hash`, `rol`, `activo`, `ultimo_acceso` | Un administrador inicial. El hash nunca sale por el API. |
| `sesiones` | `id` (SHA-256 del token), `usuario_id`, `expira_en`, `ip`, `user_agent` | Se purgan las vencidas al iniciar sesión. |
| `auditoria` | `proyecto_id`, `entidad`, `entidad_id`, `accion`, `datos_antes`, `datos_despues`, `usuario_id`, `fecha` | Trazabilidad general; `datos_*` son JSON. |
| `historial_avances` | `actividad_id`, porcentajes/estados anterior y nuevo, `observacion`, `usuario_id`, `fecha` | Historial específico de avance. |

### Proyecto y obra

| Tabla | Campos clave | Restricciones y relaciones |
|---|---|---|
| `proyectos` | `id`, `nombre`, `moneda`, fechas, `activo` | `nombre` único. Moneda COP por defecto. Soporta más de un proyecto. |
| `etapas` | `id`, `proyecto_id`, `codigo`, `nombre`, `orden`, `activa`, `eliminada_en` | FK a proyecto; `(proyecto_id, codigo)` único; borrado lógico. |
| `actividades` | `id`, `etapa_id`, `codigo`, `nombre`, fechas, `duracion_planificada_dias`, `estado`, `porcentaje_avance`, `activa`, `eliminada_en` | FK a etapa; `(etapa_id, codigo)` único; CHECK de fechas, duración y avance 0–100. |
| `presupuesto_partidas` | `id`, `proyecto_id`, `tipo`, `categoria`, `descripcion`, `valor_presupuestado`, `activo` | **Legado:** se conserva por compatibilidad, pero no forma parte del presupuesto vigente. El presupuesto se calcula con materiales + mano de obra de las actividades. |

### Materiales y compras

| Tabla | Campos clave | Restricciones y relaciones |
|---|---|---|
| `materiales` | `id`, `proyecto_id`, `nombre`, `descripcion`, `unidad_medida`, `activo` | Único por `(proyecto_id, nombre, unidad_medida)`. Se desactiva lógicamente. |
| `actividad_materiales` | `id`, `actividad_id`, `material_id`, `cantidad_presupuestada`, `precio_unitario_presupuestado`, `observaciones` | Único por `(actividad_id, material_id)`. Es la línea de presupuesto. `valor_presupuestado` es derivado. |
| `compras_materiales` | `id`, `actividad_material_id`, `fecha_compra`, `cantidad`, `precio_unitario`, `proveedor_id`, `numero_factura`, `anulada_en`, `motivo_anulacion` | N compras por línea. Cantidad > 0 y precio ≥ 0. El valor real es derivado. |

### Mano de obra

| Tabla | Campos clave | Restricciones y relaciones |
|---|---|---|
| `mano_obra` | `id`, `actividad_id`, `descripcion`, `responsable`, `valor_presupuestado`, `valor_comprometido`, `observaciones` | Valores ≥ 0. El estado de pago no se almacena: se calcula. |
| `pagos_mano_obra` | `id`, `mano_obra_id`, `gasto_id` único, `observaciones` | Uno a uno con gasto; N pagos por registro de mano de obra. |

### Gastos, proveedores y documentos

| Tabla | Campos clave | Restricciones y relaciones |
|---|---|---|
| `proveedores` | `id`, `proyecto_id`, `nombre`, `nit`, contacto, `activo` | Se desactiva lógicamente; las compras históricas se conservan. |
| `gastos` | `id`, `proyecto_id`, `actividad_id`, `categoria`, `tipo`, `descripcion`, `valor`, `fecha`, `proveedor_id`, `beneficiario`, `metodo_pago`, `numero_comprobante`, `origen`, `compra_material_id`, `anulado_en` | CHECK de valor > 0 y de coherencia entre `origen`, `tipo` y `compra_material_id`. Libro de pagos. |
| `documentos` | `id`, `proyecto_id`, `actividad_id`, `gasto_id`, `compra_material_id`, `nombre_original`, `mime_type`, `tamano_bytes`, `hash_sha256`, `descripcion` | CHECK: exactamente un vínculo de origen (actividad, gasto o compra). |
| `documento_archivos` | `documento_id`, `contenido` LONGBLOB | Separado para no cargar archivos en listados; `ON DELETE CASCADE` solo del contenido al borrar metadatos, que no se expone como borrado físico en la interfaz. |

## Relaciones y claves foráneas

- Todas las FK usan `ON DELETE RESTRICT` salvo `sesiones` (cascada desde usuario), `auditoria`/`pagos_mano_obra`/`compras` con `SET NULL` en usuarios y `documento_archivos` (cascada desde su metadato). En la práctica no se borran usuarios ni registros financieros.
- Los gastos de material referencian su compra (`compra_material_id`); los gastos de mano de obra se relacionan con `pagos_mano_obra.gasto_id`.
- Las tablas de catálogo y actividades se desactivan o archivan lógicamente; no se eliminan si tienen historial.

## Índices y búsquedas

- Etapas: `(proyecto_id, codigo)` único y `(proyecto_id, orden)`.
- Actividades: `(etapa_id, codigo)` único, `(estado, fecha_fin)` y `(activa, eliminada_en)`.
- Compras: `(actividad_material_id, fecha_compra)` y proveedor.
- Gastos: `(proyecto_id, fecha)`, `(proyecto_id, tipo)`, `(proyecto_id, actividad_id)`, compra.
- Documentos: por proyecto, actividad, gasto y compra.
- Auditoría: `(entidad, entidad_id, fecha)` y `(proyecto_id, fecha)`.

## Tipos de datos y convenciones

- Identificadores: `BIGINT UNSIGNED AUTO_INCREMENT`.
- Importes: `DECIMAL(18,2)`. Cantidades: `DECIMAL(16,3)`. Porcentajes: `DECIMAL(5,2)` con CHECK 0–100.
- Fechas de negocio: `DATE` (AAAA-MM-DD). Marcas de sistema: `DATETIME(6)` en UTC; la conexión fija `time_zone='+00:00'`.
- Textos: `utf8mb4` / `utf8mb4_unicode_ci`.
- JSON: solo para instantáneas de auditoría (`datos_antes`, `datos_despues`).
- La base no almacena totales agregados de presupuesto, costo, pagos ni avance general: se derivan de los hechos almacenados.

## Operaciones que preservan historial

| Acción del usuario | Efecto en datos |
|---|---|
| Eliminar actividad | `eliminada_en` y `activa=0`; los hijos financieros y el historial permanecen. |
| Desactivar actividad/material/proveedor | `activa`/`activo=0`; se conservan referencias y documentos. |
| Anular compra | `anulada_en`, usuario y motivo; solo si no tiene pagos vigentes. |
| Anular pago o gasto manual | `anulado_en`, usuario y motivo; deja de sumar, pero permanece. |
| Anular partida presupuestal (legado) | `activo=0`; el registro y la auditoría permanecen, pero no afecta el presupuesto por actividades. |
| Cerrar sesión | Se elimina la sesión; no afecta datos del proyecto. |
