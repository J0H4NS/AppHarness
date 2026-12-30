# Arquitectura de AppHarness

## 1. Contexto y decisiones principales

AppHarness es una aplicación personal para controlar el avance físico y financiero de una vivienda. El diseño prioriza bajo costo, pocas piezas de infraestructura, separación clara de responsabilidades y trazabilidad financiera.

| Decisión | Elección | Motivo |
|---|---|---|
| Backend | Node.js 24 + Express 5 + `mysql2` | Un solo lenguaje y ecosistema sencillo; SQL explícito y portable a MySQL/TiDB. |
| Frontend | HTML5, CSS3 y JavaScript ES modules, sin framework ni build | Cumple el requisito tecnológico y reduce herramientas que mantener. |
| Despliegue | Un servicio web Render que sirve SPA + API | Evita CORS/cookies entre dominios y simplifica el plan gratuito. La frontera `/api/v1` permite separar después. |
| Base de datos | MySQL 8 local; TiDB Cloud Starter en producción | Compatible con MySQL, gratuito y sin administración de servidor. |
| Cálculos | En el backend, desde datos base almacenados | Evita totales duplicados y mantiene consistencia entre módulos. |
| Dinero | `DECIMAL(18,2)` en COP | Exactitud monetaria; nunca `FLOAT` para importes. |
| Archivos | Contenido en base de datos, previa validación | Render Free tiene disco efímero; evita otro proveedor en la primera versión. |
| Auditoría | Aplicación + tablas `auditoria` e `historial_avances` | TiDB no ofrece triggers/procedimientos; la lógica queda versionada y testeable. |
| Seguridad | Sesión con cookie, `scrypt`, Zod, Helmet, rate limit | Sin registro público y con credenciales fuera del repositorio. |

### Opciones descartadas

- **Aiven MySQL Free:** su plan gratuito está siendo retirado; no es una base recomendable para un proyecto nuevo ([Aiven](https://aiven.io/docs/products/mysql/howto/mysql-free-tier-migration-options)).
- **Dos servicios gratuitos separados (frontend estático + API):** complica cookies de sesión y CORS. El frontend se sirve desde el mismo Express y sigue siendo una SPA independiente.
- **ORM:** el dominio financiero requiere agregaciones y validaciones de saldo; SQL parametrizado explícito es más directo y transparente.
- **Borrado físico en cascada:** prohibido en información financiera; se usa borrado lógico/anulación.

## 2. Componentes

```text
Navegador (SPA)
  │  HTML/CSS/JS + fetch('/api/v1/...') + cookie de sesión
  ▼
Express
  ├── seguridad y sesión (Helmet, cookies, rate limit, origen)
  ├── archivos estáticos de frontend/
  ├── /api/v1: auth, proyectos, etapas, actividades, materiales,
  │             mano de obra, gastos, presupuesto, dashboard, documentos
  └── manejo central de errores
        │ mysql2 (pool, consultas parametrizadas)
        ▼
MySQL 8 / TiDB Cloud Starter
```

### Backend

- `src/app.js`: composición de Express, CSP, JSON, cookies, estáticos y API.
- `src/routes.js`: monta routers y exige autenticación después del login.
- `src/modules/*`: un router por dominio. La validación de entrada, las reglas de negocio y las transacciones viven en el mismo módulo para que sean fáciles de seguir.
- `src/lib/http.js`: esquemas Zod reutilizables, errores `ApiError`, parseo de ids, fechas y días calendario.
- `src/lib/money.js`: aritmética exacta con `BigInt` para validar cantidades × precio y sumas en centavos.
- `src/lib/audit.js`: inserción de auditoría dentro de la misma transacción que el cambio.
- `src/db/*`: pool, migraciones SQL versionadas y seed idempotente.

### Frontend

- `js/app.js`: estado de sesión/proyecto, router por hash, navegación, modales globales y eventos.
- `js/api.js`: cliente `fetch` centralizado; convierte errores del API en excepciones con código y detalle.
- `js/ui.js`: iconos, carga, estados vacíos, toasts, modales de formulario/confirmación.
- `js/pages/*`: una vista por dominio (`dashboard`, `obra`, `cronograma`, `materiales`, `mano-obra`, `gastos`, `presupuesto`, `actividad`, `material`, catálogos).
- `vendor/chart.umd.min.js`: Chart.js incluido localmente para evitar CDN/CSP.

Las vistas usan `innerHTML` con todo dato dinámico escapado mediante `esc()`, y vuelven a consultar el API tras cada mutación. El dashboard y los resúmenes no almacenan totales: se recalculan desde las tablas base.

## 3. Flujo de una operación

1. El navegador envía la solicitud con la cookie de sesión y un `Origin` del mismo dominio.
2. Express valida origen (salvo GET/HEAD/OPTIONS), sesión y cuerpo con Zod.
3. El módulo abre una transacción cuando el cambio afecta varias tablas.
4. Se insertan/actualizan los datos base y la auditoría en la misma transacción.
5. Los cálculos derivados se consultan por agregación al abrir el dashboard o un resumen.
6. El frontend recibe la respuesta y vuelve a pintar la vista; los gráficos se destruyen antes de crear los nuevos.

## 4. Reglas de negocio implementadas

### Obra

- Una etapa pertenece a un proyecto; una actividad pertenece a una etapa.
- El código de etapa es único por proyecto y el de actividad por etapa.
- Las fechas y la duración planificada son independientes. `duracion_calendario_dias` se calcula con `DATEDIFF(fin, inicio) + 1`.
- El estado y el porcentaje se normalizan: 100 % implica `completada`; una actividad completada queda en 100 %; una pendiente con avance > 0 pasa a `en_proceso`.
- Cada cambio de estado/avance crea un registro en `historial_avances`; cada cambio general crea auditoría.
- Desactivar una actividad conserva todos sus datos y su historial.
- **Eliminar** una actividad es un borrado lógico: deja de listarse y de aportar su presupuesto a la base vigente, pero sus compras, compromisos, pagos y documentos históricos siguen contando en los informes. No hay cascada.
- Una etapa solo se archiva si no tiene actividades no eliminadas.

### Materiales y compras

- El catálogo de materiales es por proyecto.
- Una línea `actividad_materiales` relaciona una actividad con un material y guarda cantidad/precio presupuestados.
- Debajo puede haber muchas `compras_materiales`, cada una con fecha, cantidad, precio, proveedor, factura y notas.
- La compra puede pagarse total o parcialmente mediante filas de `gastos` con `origen='compra_material'`.
- No se puede pagar más que el valor total de la compra ni reducir una compra por debajo de lo ya pagado.
- Una compra con pagos vigentes no se anula; primero se anulan los pagos. Las compras y pagos anulados quedan visibles para trazabilidad.
- Una línea con compras no se elimina; se ajusta su presupuesto.
- Un material inactivo no se puede usar en nuevas líneas ni compras; las existentes se conservan.

### Mano de obra

- Cada registro de `mano_obra` pertenece a una actividad y guarda `valor_presupuestado` y `valor_comprometido`.
- Cada pago parcial crea un gasto con `origen='pago_mano_obra'` y un enlace uno a uno en `pagos_mano_obra`.
- El estado de pago es derivado: sin pagos vigentes = pendiente; pagado menor que comprometido = parcial; pagado igual al comprometido = pagado.
- No se puede pagar más que el saldo comprometido ni bajar el compromiso por debajo de lo pagado.
- Un registro con pagos no se elimina. Los pagos pueden anularse desde Gastos y dejan de contar.

### Gastos

- `gastos` es el libro único de **desembolsos pagados**. No guarda valores presupuestados.
- Los orígenes válidos son `manual`, `compra_material` y `pago_mano_obra`. Los pagos de material y mano de obra no se crean manualmente desde la pantalla general, evitando duplicados.
- Los gastos generales manuales admiten transporte, herramienta, imprevisto u otro, con actividad opcional y proveedor o beneficiario obligatorio.
- Anular un gasto no lo borra: deja de sumar y se conserva con motivo, usuario y fecha.
- Los soportes adjuntos se validan por tipo real y tamaño; la descarga exige sesión.

### Presupuesto e indicadores

```
presupuestoActividad = Σ materiales presupuestados de la actividad
                     + Σ mano de obra presupuestada de la actividad
presupuestoEtapa     = Σ presupuestoActividad de sus actividades no eliminadas
presupuestoMateriales = Σ materiales presupuestados de todas las actividades
presupuestoManoObra   = Σ mano de obra presupuestada de todas las actividades
presupuestoTotal      = Σ presupuestoEtapa = presupuestoMateriales + presupuestoManoObra

costoMateriales       = Σ compras_materiales no anuladas (cantidad × precio)
pagoMateriales        = Σ gastos no anulados con origen compra_material
costoManoObra         = Σ mano_obra.valor_comprometido
pagoManoObra          = Σ gastos no anulados con origen pago_mano_obra
otrosGastos           = Σ gastos no anulados con origen manual

costoRealEjecutado    = costoMateriales + costoManoObra + otrosGastos
totalPagado           = pagoMateriales + pagoManoObra + otrosGastos
porPagar              = (costoMateriales − pagoMateriales) + (costoManoObra − pagoManoObra)
saldoDisponible       = presupuestoTotal − costoRealEjecutado
variacionPresupuestal = costoRealEjecutado − presupuestoTotal
```

El presupuesto de obra se construye exclusivamente dentro de las actividades: materiales + mano de obra. La etapa (actividad principal) es la suma de sus actividades y el proyecto es la suma de sus etapas. Los gastos generales (transporte, herramientas, imprevistos u otros) se controlan como costo real pagado, sin presupuesto por actividad. La tabla legada `presupuesto_partidas` no forma parte del presupuesto vigente.

Los saldos se acotan a cero cuando corresponda y los sobrepagos están prohibidos por el servicio, por lo que no aparecen saldos negativos por pagar. El presupuesto y los costos de actividades eliminadas se tratan como se indica arriba: el presupuesto de la actividad archivada sale de la base vigente, los movimientos reales permanecen.

La fecha de corte usa `APP_TIMEZONE` (`America/Bogota` por defecto), no la zona del servidor. Las marcas de tiempo se guardan en UTC.

## 5. Seguridad

- **Sesión:** token aleatorio de 32 bytes; en base solo se guarda su SHA-256. Cookie `appharness_session`, `HttpOnly`, `SameSite=Lax`, `Secure` en producción, ruta `/`.
- **Contraseñas:** `scrypt` con sal aleatoria de 16 bytes y comparación de tiempo constante.
- **Fuerza bruta:** límite de intentos de login y límite general por IP.
- **CSRF/origen:** las operaciones no idempotentes con cabecera `Origin` deben coincidir con `APP_ORIGIN`; en Render producción se usa `RENDER_EXTERNAL_URL` si `APP_ORIGIN` no está definido. En desarrollo se acepta `localhost`/`127.0.0.1` del mismo servidor.
- **XSS:** el cliente escapa los datos dinámicos; CSP restringe scripts a `'self'` y estilos inline necesarios para las barras de progreso.
- **SQL:** todas las consultas usan parámetros; los identificadores interpolados se limitan a nombres validados por regex.
- **Archivos:** máximo `MAX_UPLOAD_MB`, memoria controlada, detección por firma binaria y almacenamiento protegido por sesión.
- **Secretos:** `.env` fuera del repositorio; variables en el proveedor. No hay claves reales en ejemplos, semillas ni pruebas.
- **Errores:** mensajes genéricos para 5xx; detalles de validación solo para 4xx. Las pilas no se exponen por defecto.

## 6. Rendimiento y límites

- El volumen esperado (decenas de actividades y cientos o miles de movimientos) hace viable calcular el dashboard en línea.
- Los índices cubren claves foráneas, fechas, estados y búsquedas principales.
- Se recomienda `DB_CONNECTION_LIMIT` bajo en planes gratuitos y conexiones con vida útil corta; TiDB puede cerrar conexiones inactivas.
- Render Free suspende el servicio por inactividad y el disco es efímero; por eso los adjuntos están en la base.
- Los soportes en base simplifican el MVP, pero no son adecuados para archivos masivos. La interfaz `documentos` permitiría migrar a R2/S3 en una fase posterior.

## 7. Riesgo y evolución

- **Cuotas gratuitas:** pueden cambiar. Antes de producción hay que revisar límites vigentes de Render y TiDB.
- **Sin respaldo automático propio:** se debe usar el respaldo del proveedor o exportar con regularidad.
- **Un administrador:** suficiente para el alcance personal. Añadir más usuarios requiere roles y aislamiento explícito por proyecto.
- **Duración:** si en el futuro se requiere duración en días laborables, debe añadirse un calendario de festivos y una regla explícita; no se debe reinterpretar el dato histórico.
- **Separación de frontend:** es posible publicar `frontend/` por separado, pero requeriría definir CORS, cookies entre sitios y configuración de `APP_ORIGIN`/API.
