# AppHarness

Aplicación web personal para controlar el avance físico y financiero de la construcción de una vivienda. Centraliza el cronograma, los materiales y sus compras, la mano de obra con pagos parciales, los gastos pagados, el presupuesto y los indicadores del proyecto.

El proyecto está pensado para infraestructura gratuita y de bajo mantenimiento: **Node.js + Express + frontend HTML/CSS/JavaScript + MySQL/TiDB Cloud Starter**.

**Aplicación desplegada:** [https://appharness.onrender.com](https://appharness.onrender.com) (plan gratuito de Render + TiDB Cloud Starter; el primer acceso tras inactividad puede tardar ~50 segundos).

## Funcionalidades

- **Obra:** etapas y actividades independientes, fechas, duración planificada, días calendario calculados, estado, porcentaje de avance, activación, eliminación lógica y observaciones.
- **Cronograma:** vista Gantt por etapas y actividades, con avance, estados, retrasos, actividades inactivas y próximas a iniciar.
- **Materiales:** catálogo por proyecto, presupuesto por actividad, compras reales, pagos iniciales y parciales, anulación con historial y diferencia presupuesto/costo real.
- **Mano de obra:** presupuesto y valor comprometido por trabajo, pagos parciales, saldo pendiente, estado de pago calculado y diferencia frente al presupuesto.
- **Gastos:** libro único de desembolsos pagados; gastos generales manuales y pagos originados en materiales o mano de obra, con anulación y soportes adjuntos.
- **Presupuesto:** cada actividad suma sus materiales y mano de obra presupuestados; cada etapa (actividad principal) suma sus actividades y el proyecto suma sus etapas.
- **Dashboard:** presupuesto, costo real, pagos, saldo, variación, avance ponderado, conteos de actividades y gráficos.
- **Trazabilidad:** historial de avances, auditoría de cambios, anulación de pagos/compras sin borrado físico y borrado lógico de actividades.
- **Seguridad:** inicio de sesión, sesiones con cookie `HttpOnly`, contraseñas con `scrypt`, validación con Zod, consultas parametrizadas, Helmet/CSP, rate limiting y validación de archivos por contenido.
- **Responsive:** menú lateral convertible en cajón móvil, tarjetas, gráficos y tablas adaptables.

## Tecnologías

| Capa | Tecnología |
|---|---|
| Frontend | HTML5, CSS3, JavaScript ES modules, Chart.js local, Gantt propio |
| Backend | Node.js 24, Express 5, `mysql2`, Zod, Helmet, `express-rate-limit`, Multer |
| Base de datos | MySQL 8+ en local; TiDB Cloud Starter (compatible con MySQL) en producción |
| Pruebas | `node:test`, `supertest`, MySQL real |
| Despliegue | Render Free + TiDB Cloud Starter |

## Estado de los datos iniciales

La base se carga con **10 etapas y 28 actividades** correspondientes al cronograma actualizado:

- Se incluyen las etapas 1 a 10, entre ellas **PRELIMINARES**, **CIMENTACIÓN**, **ESTRUCTURA**, **MAMPOSTERÍA**, **INSTALACIONES ELÉCTRICAS**, **INSTALACIONES HIDROSANITARIAS**, **OBRA GRIS**, **CUBIERTA**, **PISOS** y **PINTURA Y FACHADA**.
- Se incluye la actividad **9.3 Baños**.
- Se cargan las fechas y duraciones suministradas. Las actividades pueden tener fechas y duración distintas entre sí; no se fuerzan valores por etapa.
- **No se cargan presupuestos, materiales, compras, mano de obra ni gastos de ejemplo.** El presupuesto inicial es cero hasta que se registre información real.

### Regla de duración

Las fechas y duraciones suministradas no coinciden con una única regla de calendario. Por eso AppHarness separa dos conceptos:

- **Duración planificada:** valor editable que se conserva para cada actividad (por ejemplo, 7, 25 o 35 días).
- **Duración calendario:** se calcula automáticamente como días calendario inclusivos entre la fecha de inicio y la fecha de fin. Se muestra como dato informativo.

Al crear una actividad nueva sin duración planificada, el backend usa los días calendario como valor inicial. En edición, la duración planificada no se sobrescribe silenciosamente.

## Inicio rápido local

Requisitos: Node.js 22 o superior (recomendado 24), pnpm 11 y, opcionalmente, Docker Desktop para levantar MySQL.

```powershell
git clone https://github.com/J0H4NS/AppHarness.git
cd AppHarness
pnpm install
Copy-Item .env.example .env

# Edita .env: como mínimo define ADMIN_EMAIL y una ADMIN_PASSWORD de 10+ caracteres.
docker compose up -d db

pnpm db:setup
pnpm admin:create
pnpm dev
```

Abre `http://localhost:3000` e inicia sesión con el administrador que configuraste. En macOS/Linux usa `cp .env.example .env`.

`pnpm admin:create` crea o actualiza el administrador indicado en `ADMIN_EMAIL` y `ADMIN_PASSWORD`. No guardes credenciales reales en Git; el archivo `.env` está ignorado.

Si no usas Docker, crea una base MySQL 8+ compatible y ajusta las variables `DB_*`. Para pruebas locales se validó con MariaDB 11.4.5, compatible con el esquema MySQL usado.

## Variables de entorno

| Variable | Uso | Valor por defecto |
|---|---|---|
| `NODE_ENV` | `development`, `test` o `production` | `development` |
| `PORT` | Puerto HTTP | `3000` |
| `APP_ORIGIN` | Origen público canónico para validar solicitudes que modifican datos. En Render se infiere de `RENDER_EXTERNAL_URL` si no se define. | `http://localhost:3000` |
| `APP_TIMEZONE` | Zona horaria para fecha de corte del dashboard | `America/Bogota` |
| `SESSION_TTL_DAYS` | Duración de la sesión | `7` |
| `MAX_UPLOAD_MB` | Tamaño máximo de soportes | `5` |
| `DB_HOST`, `DB_PORT` | Servidor MySQL/TiDB | `127.0.0.1`, `3306` |
| `DB_USER`, `DB_PASSWORD` | Usuario y contraseña de base de datos | `appharness`, `appharness_dev` |
| `DB_NAME` | Nombre de la base | `appharness` |
| `DB_CREATE` | La migración crea la base si no existe | `true` |
| `DB_SSL`, `DB_SSL_REJECT_UNAUTHORIZED` | TLS para bases administradas | `false`, `true` |
| `DB_CONNECTION_LIMIT` | Conexiones del pool | `5` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Solo para `admin:create` o el primer arranque en un despliegue nuevo | — |

No hay credenciales reales en el repositorio. En producción se configuran en el panel del proveedor.

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm dev` | Servidor local con recarga del backend |
| `pnpm start` | Inicia el servidor |
| `pnpm db:setup` | Aplica migraciones y carga los datos iniciales de referencia |
| `pnpm db:migrate` | Aplica migraciones pendientes |
| `pnpm db:seed` | Carga etapas/actividades iniciales de forma idempotente |
| `pnpm admin:create` | Crea o actualiza el administrador desde variables de entorno |
| `pnpm test` | Ejecuta pruebas unitarias y de integración contra MySQL |

### Pruebas

Las pruebas de integración crean y eliminan una base llamada `appharness_test`; nunca usan la base de desarrollo. El usuario de base de datos debe tener permiso para crear y eliminar esa base. Ejemplo local con el contenedor incluido:

```powershell
$env:NODE_ENV = "test"
$env:DB_USER = "root"
$env:DB_PASSWORD = "root_dev"
pnpm test
```

## Modelo financiero

- **Presupuestado:** suma de los materiales y la mano de obra presupuestados dentro de cada actividad. La etapa es la suma de sus actividades y el proyecto es la suma de sus etapas. Los gastos generales no forman parte del presupuesto de obra.
- **Comprometido / costo real:** compras de materiales no anuladas + valor comprometido de mano de obra + gastos generales pagados.
- **Pagado:** suma de todos los gastos no anulados. Cada pago de material o mano de obra crea un gasto con su origen; no se registra dos veces desde la pantalla general.
- **Por pagar:** saldo de compras de materiales + saldo de mano de obra.
- **Saldo disponible:** presupuesto − costo real ejecutado.
- **Variación presupuestal:** costo real ejecutado − presupuesto.
- **Avance general:** promedio ponderado por duración planificada de las actividades activas.

Todos los importes se almacenan en COP como `DECIMAL(18,2)` y se muestran sin decimales cuando corresponde. Las fechas se almacenan como fechas ISO y se muestran `DD/MM/AAAA`.

Las reglas completas, incluidas las de eliminación lógica y forma de pago, están en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) y el detalle de tablas en [docs/MODELO_DATOS.md](docs/MODELO_DATOS.md).

## Estructura del proyecto

```text
appharness/
├── backend/
│   ├── src/
│   │   ├── app.js, server.js, routes.js
│   │   ├── config/env.js
│   │   ├── db/pool.js, migrate.js, seed.js
│   │   ├── middleware/auth.js, errors.js
│   │   ├── modules/          # auth, proyectos, etapas, actividades,
│   │   │                     # materiales, mano-obra, gastos, dashboard, documentos
│   │   ├── lib/              # dinero, fechas, auditoría, contraseña, HTTP
│   │   └── scripts/          # crear/arrancar administrador
│   └── tests/
├── frontend/
│   ├── index.html
│   ├── css/styles.css
│   ├── js/                   # SPA, páginas, componentes, API
│   └── vendor/               # Chart.js local
├── database/
│   ├── migrations/           # SQL versionado
│   └── seeds/                # cronograma inicial de referencia
├── docs/
├── .github/workflows/ci.yml
├── docker-compose.yml
├── render.yaml
└── .env.example
```

El backend sirve la SPA y la API bajo el mismo origen. El frontend no necesita compilación. Para el despliegue, Render ejecuta migraciones, carga los datos iniciales de referencia, crea el primer administrador si la tabla de usuarios está vacía y arranca el servidor.

## Despliegue

La configuración para Render y las instrucciones paso a paso para TiDB Cloud Starter están en [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

**Despliegue actual:** [https://appharness.onrender.com](https://appharness.onrender.com)

- **Aplicación:** servicio web `appharness` en Render Free, región Oregon, desplegado desde `render.yaml` y verificado en producción.
- **Base de datos:** TiDB Cloud Starter, MySQL Compatible, AWS N. Virginia, con límite de gasto mensual en `$0`.
- **Estado:** el primer administrador y los datos iniciales (10 etapas y 28 actividades, sin cifras financieras) se crearon durante el primer despliegue.
- **Actualizaciones:** el Blueprint se creó usando la URL del repositorio público, por lo que un `push` a `main` no dispara auto-deploy. Para cambios de código hay que entrar al servicio en Render y usar **Manual Deploy → Deploy latest commit**. **Manual sync** del Blueprint se usa cuando cambia `render.yaml` o la infraestructura; si solo cambia el código, Render puede responder "Resources already up to date" sin redesplegar.

El plan gratuito de Render suspende el servicio tras 15 minutos de inactividad; el siguiente acceso puede tardar aproximadamente 50 segundos o más. TiDB Cloud Starter tiene cuotas mensuales gratuitas. Las credenciales de la base y del administrador **no** están en este repositorio: viven en las variables de entorno de Render.

## Seguridad y operación

- No hay registro público de usuarios; el acceso es para el administrador configurado.
- Las contraseñas se almacenan con `scrypt` y sal aleatoria; nunca en texto plano.
- Las cookies de sesión son `HttpOnly`, `SameSite=Lax` y `Secure` en producción.
- Las rutas privadas exigen sesión; las solicitudes que modifican datos validan el origen en producción.
- Las consultas usan marcadores parametrizados de `mysql2`; no se concatenan valores de usuario en SQL.
- Los archivos adjuntos se validan por firma binaria (PDF, JPG, PNG, WebP), tienen límite de tamaño y se guardan en la base para sobrevivir al disco efímero de Render.
- El historial de avances y la auditoría se conservan; las actividades, materiales y proveedores se desactivan/archivan en lugar de borrarse físicamente cuando existe historial.

Para respaldo, revisa [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md#respaldo-y-recuperación). No se incluyen credenciales, claves ni URLs de bases reales.

## Limitaciones conocidas

- Un solo administrador; no hay roles múltiples ni invitaciones.
- La autenticación es local a la aplicación, sin recuperación por correo.
- No se integra con bancos, facturación electrónica ni conciliación bancaria.
- Los soportes se guardan en la base (límite de 5 MB por archivo); para volúmenes grandes conviene migrar a un almacén de objetos.
- TiDB no ejecuta triggers ni procedimientos almacenados: las reglas viven en el backend y en restricciones del esquema.
- El despliegue real y el envío a GitHub requieren credenciales de las cuentas del propietario; no se inventan ni se versionan.

## Documentación

- [Arquitectura y reglas de negocio](docs/ARQUITECTURA.md)
- [Modelo de datos](docs/MODELO_DATOS.md)
- [Despliegue, respaldo y actualización](docs/DESPLIEGUE.md)
