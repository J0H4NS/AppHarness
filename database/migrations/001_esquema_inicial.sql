-- AppHarness · esquema relacional inicial (MySQL 8+ / TiDB Cloud Starter)
-- Todos los importes están en COP y se almacenan como DECIMAL(18,2).

CREATE TABLE usuarios (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  rol ENUM('admin') NOT NULL DEFAULT 'admin',
  activo TINYINT(1) NOT NULL DEFAULT 1,
  ultimo_acceso DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_usuarios_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sesiones (
  id CHAR(64) NOT NULL,
  usuario_id BIGINT UNSIGNED NOT NULL,
  expira_en DATETIME(6) NOT NULL,
  ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_sesiones_usuario (usuario_id),
  KEY idx_sesiones_expira (expira_en),
  CONSTRAINT fk_sesiones_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE proyectos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre VARCHAR(150) NOT NULL,
  descripcion TEXT NULL,
  ubicacion VARCHAR(255) NULL,
  moneda CHAR(3) NOT NULL DEFAULT 'COP',
  fecha_inicio DATE NULL,
  fecha_fin_estimada DATE NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_proyectos_nombre (nombre),
  CONSTRAINT fk_proyectos_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_proyectos_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE etapas (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proyecto_id BIGINT UNSIGNED NOT NULL,
  codigo VARCHAR(20) NOT NULL,
  nombre VARCHAR(160) NOT NULL,
  descripcion TEXT NULL,
  orden INT NOT NULL DEFAULT 0,
  activa TINYINT(1) NOT NULL DEFAULT 1,
  eliminada_en DATETIME(6) NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_etapas_proyecto_codigo (proyecto_id, codigo),
  KEY idx_etapas_proyecto_orden (proyecto_id, orden),
  CONSTRAINT fk_etapas_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos (id) ON DELETE RESTRICT,
  CONSTRAINT fk_etapas_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_etapas_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE actividades (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  etapa_id BIGINT UNSIGNED NOT NULL,
  codigo VARCHAR(20) NOT NULL,
  nombre VARCHAR(180) NOT NULL,
  descripcion TEXT NULL,
  fecha_inicio DATE NULL,
  fecha_fin DATE NULL,
  duracion_planificada_dias INT NULL,
  estado ENUM('pendiente','en_proceso','completada','suspendida') NOT NULL DEFAULT 'pendiente',
  porcentaje_avance DECIMAL(5,2) NOT NULL DEFAULT 0,
  observaciones TEXT NULL,
  orden INT NOT NULL DEFAULT 0,
  activa TINYINT(1) NOT NULL DEFAULT 1,
  eliminada_en DATETIME(6) NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_actividades_etapa_codigo (etapa_id, codigo),
  KEY idx_actividades_etapa (etapa_id),
  KEY idx_actividades_estado_fecha (estado, fecha_fin),
  KEY idx_actividades_activa (activa, eliminada_en),
  CONSTRAINT fk_actividades_etapa FOREIGN KEY (etapa_id) REFERENCES etapas (id) ON DELETE RESTRICT,
  CONSTRAINT fk_actividades_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_actividades_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT chk_actividades_fechas CHECK (fecha_inicio IS NULL OR fecha_fin IS NULL OR fecha_fin >= fecha_inicio),
  CONSTRAINT chk_actividades_duracion CHECK (duracion_planificada_dias IS NULL OR duracion_planificada_dias > 0),
  CONSTRAINT chk_actividades_avance CHECK (porcentaje_avance >= 0 AND porcentaje_avance <= 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE historial_avances (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actividad_id BIGINT UNSIGNED NOT NULL,
  porcentaje_anterior DECIMAL(5,2) NOT NULL,
  porcentaje_nuevo DECIMAL(5,2) NOT NULL,
  estado_anterior ENUM('pendiente','en_proceso','completada','suspendida') NOT NULL,
  estado_nuevo ENUM('pendiente','en_proceso','completada','suspendida') NOT NULL,
  observacion VARCHAR(500) NULL,
  usuario_id BIGINT UNSIGNED NULL,
  fecha DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_historial_actividad_fecha (actividad_id, fecha),
  CONSTRAINT fk_historial_actividad FOREIGN KEY (actividad_id) REFERENCES actividades (id) ON DELETE RESTRICT,
  CONSTRAINT fk_historial_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE auditoria (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proyecto_id BIGINT UNSIGNED NULL,
  entidad VARCHAR(50) NOT NULL,
  entidad_id BIGINT UNSIGNED NULL,
  accion VARCHAR(30) NOT NULL,
  descripcion VARCHAR(255) NULL,
  datos_antes JSON NULL,
  datos_despues JSON NULL,
  usuario_id BIGINT UNSIGNED NULL,
  fecha DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_auditoria_entidad (entidad, entidad_id, fecha),
  KEY idx_auditoria_proyecto_fecha (proyecto_id, fecha),
  CONSTRAINT fk_auditoria_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos (id) ON DELETE SET NULL,
  CONSTRAINT fk_auditoria_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE proveedores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proyecto_id BIGINT UNSIGNED NOT NULL,
  nombre VARCHAR(180) NOT NULL,
  nit VARCHAR(40) NULL,
  contacto VARCHAR(120) NULL,
  telefono VARCHAR(50) NULL,
  email VARCHAR(190) NULL,
  direccion VARCHAR(255) NULL,
  notas TEXT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_proveedores_proyecto_nombre (proyecto_id, nombre),
  CONSTRAINT fk_proveedores_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos (id) ON DELETE RESTRICT,
  CONSTRAINT fk_proveedores_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_proveedores_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE materiales (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proyecto_id BIGINT UNSIGNED NOT NULL,
  nombre VARCHAR(180) NOT NULL,
  descripcion TEXT NULL,
  unidad_medida VARCHAR(40) NOT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_materiales_proyecto_nombre_unidad (proyecto_id, nombre, unidad_medida),
  CONSTRAINT fk_materiales_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos (id) ON DELETE RESTRICT,
  CONSTRAINT fk_materiales_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_materiales_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE actividad_materiales (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actividad_id BIGINT UNSIGNED NOT NULL,
  material_id BIGINT UNSIGNED NOT NULL,
  cantidad_presupuestada DECIMAL(16,3) NOT NULL DEFAULT 0,
  precio_unitario_presupuestado DECIMAL(18,2) NOT NULL DEFAULT 0,
  observaciones TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_actividad_material (actividad_id, material_id),
  KEY idx_actividad_materiales_material (material_id),
  CONSTRAINT fk_actividad_materiales_actividad FOREIGN KEY (actividad_id) REFERENCES actividades (id) ON DELETE RESTRICT,
  CONSTRAINT fk_actividad_materiales_material FOREIGN KEY (material_id) REFERENCES materiales (id) ON DELETE RESTRICT,
  CONSTRAINT fk_actividad_materiales_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_actividad_materiales_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT chk_actividad_materiales_cantidad CHECK (cantidad_presupuestada >= 0),
  CONSTRAINT chk_actividad_materiales_precio CHECK (precio_unitario_presupuestado >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE compras_materiales (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actividad_material_id BIGINT UNSIGNED NOT NULL,
  fecha_compra DATE NOT NULL,
  cantidad DECIMAL(16,3) NOT NULL,
  precio_unitario DECIMAL(18,2) NOT NULL,
  proveedor_id BIGINT UNSIGNED NULL,
  numero_factura VARCHAR(80) NULL,
  observaciones TEXT NULL,
  anulada_en DATETIME(6) NULL,
  anulada_por BIGINT UNSIGNED NULL,
  motivo_anulacion VARCHAR(300) NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_compras_material_fecha (actividad_material_id, fecha_compra),
  KEY idx_compras_proveedor (proveedor_id),
  CONSTRAINT fk_compras_materiales_linea FOREIGN KEY (actividad_material_id) REFERENCES actividad_materiales (id) ON DELETE RESTRICT,
  CONSTRAINT fk_compras_materiales_proveedor FOREIGN KEY (proveedor_id) REFERENCES proveedores (id) ON DELETE SET NULL,
  CONSTRAINT fk_compras_materiales_anulada_por FOREIGN KEY (anulada_por) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_compras_materiales_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_compras_materiales_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT chk_compras_cantidad CHECK (cantidad > 0),
  CONSTRAINT chk_compras_precio CHECK (precio_unitario >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mano_obra (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actividad_id BIGINT UNSIGNED NOT NULL,
  descripcion VARCHAR(255) NOT NULL,
  responsable VARCHAR(160) NOT NULL,
  valor_presupuestado DECIMAL(18,2) NOT NULL DEFAULT 0,
  valor_comprometido DECIMAL(18,2) NOT NULL DEFAULT 0,
  observaciones TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_mano_obra_actividad (actividad_id),
  CONSTRAINT fk_mano_obra_actividad FOREIGN KEY (actividad_id) REFERENCES actividades (id) ON DELETE RESTRICT,
  CONSTRAINT fk_mano_obra_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_mano_obra_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT chk_mano_obra_presupuesto CHECK (valor_presupuestado >= 0),
  CONSTRAINT chk_mano_obra_comprometido CHECK (valor_comprometido >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE gastos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proyecto_id BIGINT UNSIGNED NOT NULL,
  actividad_id BIGINT UNSIGNED NULL,
  categoria VARCHAR(80) NOT NULL,
  tipo ENUM('material','mano_obra','transporte','herramienta','imprevisto','otro') NOT NULL,
  descripcion VARCHAR(255) NOT NULL,
  valor DECIMAL(18,2) NOT NULL,
  fecha DATE NOT NULL,
  proveedor_id BIGINT UNSIGNED NULL,
  beneficiario VARCHAR(160) NULL,
  metodo_pago ENUM('efectivo','transferencia','tarjeta','cheque','otro') NOT NULL,
  numero_comprobante VARCHAR(80) NULL,
  observaciones TEXT NULL,
  origen ENUM('manual','compra_material','pago_mano_obra') NOT NULL DEFAULT 'manual',
  compra_material_id BIGINT UNSIGNED NULL,
  anulado_en DATETIME(6) NULL,
  anulado_por BIGINT UNSIGNED NULL,
  motivo_anulacion VARCHAR(300) NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_gastos_proyecto_fecha (proyecto_id, fecha),
  KEY idx_gastos_proyecto_tipo (proyecto_id, tipo),
  KEY idx_gastos_proyecto_actividad (proyecto_id, actividad_id),
  KEY idx_gastos_compra (compra_material_id),
  CONSTRAINT fk_gastos_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos (id) ON DELETE RESTRICT,
  CONSTRAINT fk_gastos_actividad FOREIGN KEY (actividad_id) REFERENCES actividades (id) ON DELETE RESTRICT,
  CONSTRAINT fk_gastos_proveedor FOREIGN KEY (proveedor_id) REFERENCES proveedores (id) ON DELETE SET NULL,
  CONSTRAINT fk_gastos_compra FOREIGN KEY (compra_material_id) REFERENCES compras_materiales (id) ON DELETE RESTRICT,
  CONSTRAINT fk_gastos_anulado_por FOREIGN KEY (anulado_por) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_gastos_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_gastos_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT chk_gastos_valor CHECK (valor > 0),
  CONSTRAINT chk_gastos_origen CHECK (
    (origen = 'manual' AND tipo IN ('transporte','herramienta','imprevisto','otro') AND compra_material_id IS NULL)
    OR (origen = 'compra_material' AND tipo = 'material' AND compra_material_id IS NOT NULL)
    OR (origen = 'pago_mano_obra' AND tipo = 'mano_obra' AND compra_material_id IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pagos_mano_obra (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mano_obra_id BIGINT UNSIGNED NOT NULL,
  gasto_id BIGINT UNSIGNED NOT NULL,
  observaciones TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_pagos_mano_obra_gasto (gasto_id),
  KEY idx_pagos_mano_obra_mano (mano_obra_id),
  CONSTRAINT fk_pagos_mano_obra_mano FOREIGN KEY (mano_obra_id) REFERENCES mano_obra (id) ON DELETE RESTRICT,
  CONSTRAINT fk_pagos_mano_obra_gasto FOREIGN KEY (gasto_id) REFERENCES gastos (id) ON DELETE RESTRICT,
  CONSTRAINT fk_pagos_mano_obra_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE presupuesto_partidas (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proyecto_id BIGINT UNSIGNED NOT NULL,
  tipo ENUM('transporte','herramienta','imprevisto','otro') NOT NULL,
  categoria VARCHAR(80) NOT NULL,
  descripcion VARCHAR(255) NOT NULL,
  valor_presupuestado DECIMAL(18,2) NOT NULL DEFAULT 0,
  observaciones TEXT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_presupuesto_partidas_proyecto (proyecto_id),
  CONSTRAINT fk_presupuesto_partidas_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos (id) ON DELETE RESTRICT,
  CONSTRAINT fk_presupuesto_partidas_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_presupuesto_partidas_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT chk_presupuesto_partidas_valor CHECK (valor_presupuestado >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE documentos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proyecto_id BIGINT UNSIGNED NOT NULL,
  actividad_id BIGINT UNSIGNED NULL,
  gasto_id BIGINT UNSIGNED NULL,
  compra_material_id BIGINT UNSIGNED NULL,
  nombre_original VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  tamano_bytes INT UNSIGNED NOT NULL,
  hash_sha256 CHAR(64) NOT NULL,
  descripcion VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_documentos_proyecto (proyecto_id),
  KEY idx_documentos_actividad (actividad_id),
  KEY idx_documentos_gasto (gasto_id),
  KEY idx_documentos_compra (compra_material_id),
  CONSTRAINT fk_documentos_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos (id) ON DELETE RESTRICT,
  CONSTRAINT fk_documentos_actividad FOREIGN KEY (actividad_id) REFERENCES actividades (id) ON DELETE RESTRICT,
  CONSTRAINT fk_documentos_gasto FOREIGN KEY (gasto_id) REFERENCES gastos (id) ON DELETE RESTRICT,
  CONSTRAINT fk_documentos_compra FOREIGN KEY (compra_material_id) REFERENCES compras_materiales (id) ON DELETE RESTRICT,
  CONSTRAINT fk_documentos_created_by FOREIGN KEY (created_by) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT chk_documentos_un_origen CHECK (
    (actividad_id IS NOT NULL) + (gasto_id IS NOT NULL) + (compra_material_id IS NOT NULL) = 1
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE documento_archivos (
  documento_id BIGINT UNSIGNED NOT NULL,
  contenido LONGBLOB NOT NULL,
  PRIMARY KEY (documento_id),
  CONSTRAINT fk_documento_archivos_documento FOREIGN KEY (documento_id) REFERENCES documentos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
