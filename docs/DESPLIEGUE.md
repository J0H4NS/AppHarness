# Despliegue, respaldo y actualización

## Arquitectura de producción

```text
GitHub (rama main)
   │ push + Manual sync (o autoDeploy si se conecta GitHub)
   ▼
Render Free · servicio web Node
   ├── frontend estático + API /api/v1
   ├── migraciones + seed + admin inicial + servidor
   └── pool mysql2 con TLS
          ▼
TiDB Cloud Starter · base MySQL-compatible
```

Esta guía asume las cuentas del propietario. **No pegues contraseñas, tokens ni cadenas de conexión en el repositorio.** Configúralos en los paneles de Render y TiDB Cloud.

## Estado actual del despliegue

| Componente | Estado actual |
|---|---|
| Aplicación | [https://appharness.onrender.com](https://appharness.onrender.com) |
| Hosting | Render Free · servicio web `appharness` · Node · región Oregon |
| Base de datos | TiDB Cloud Starter · MySQL Compatible · AWS N. Virginia (us-east-1) · límite de gasto $0/mes |
| Blueprint | Creado desde el repositorio público `J0H4NS/AppHarness`; no tiene auto-deploy conectado |
| Datos iniciales | 10 etapas y 28 actividades; presupuesto y movimientos en cero |
| Administrador | Creado en el primer despliegue; la contraseña no se documenta ni se versiona |

El servicio se validó en producción con `/api/v1/health`, inicio de sesión y carga del dashboard. Para publicar cambios hay que hacer `push` y luego, para cambios de código, usar **Manual Deploy → Deploy latest commit** en el servicio de Render. **Manual sync** del Blueprint se reserva para cambios de `render.yaml`/infraestructura; si solo cambió el código, puede indicar "Resources already up to date" sin redesplegar.

## 1. Base de datos TiDB Cloud Starter

1. Crea una cuenta en TiDB Cloud y un clúster **Starter** (antes llamado Serverless) en una región cercana a Colombia, por ejemplo AWS `us-east-1`.
2. Crea una base llamada `appharness` o usa una existente; el nombre debe cumplir `[A-Za-z0-9_]+`.
3. Obtén host, puerto (normalmente **4000**), usuario y contraseña del clúster. Habilita el acceso público con TLS. Si la consola exige lista de IP y Render no ofrece una IP fija de salida en el plan gratuito, tendrás que permitir los rangos de salida de Render o usar la opción que recomiende TiDB para servicios administrados, manteniendo una contraseña fuerte y TLS.
4. Anota los datos en tu gestor de secretos; no los envíes por el chat ni los guardes en `.env` versionado.

El plan gratuito de TiDB Cloud Starter tiene cuotas de almacenamiento y unidades de solicitud. Pueden cambiar; verifica las condiciones vigentes antes del despliegue. Las conexiones inactivas pueden cerrarse, por lo que AppHarness usa un pool pequeño.

## 2. Repositorio

El proyecto se desarrolla en `https://github.com/J0H4NS/AppHarness`. Los cambios se confirman en `main`. En el despliegue actual Render usa el repositorio público como origen del Blueprint, por lo que **no hay auto-deploy**: después del `push` hay que ejecutar **Manual Deploy** en el servicio para publicar código nuevo, o **Manual sync** en el Blueprint si cambia la infraestructura. Si se conecta el proveedor GitHub en Render, se puede habilitar auto-deploy.

Si trabajas desde otra copia:

```powershell
git clone https://github.com/J0H4NS/AppHarness.git
cd AppHarness
pnpm install --frozen-lockfile
pnpm test
```

Las pruebas necesitan un MySQL/TiDB accesible y un usuario con permiso para crear/eliminar `appharness_test`. No las apuntes a producción.

## 3. Render Blueprint

1. En Render, elige **New → Blueprint**.
2. Para el despliegue actual se usó **Public Git Repository** con la URL `https://github.com/J0H4NS/AppHarness` y se pulsó **Continue**. Alternativamente, se puede conectar el proveedor GitHub y seleccionar el repositorio; eso habilita auto-deploy.
3. Escribe el nombre del Blueprint (`AppHarness`), deja la rama `main` y la ruta vacía (Render busca `render.yaml` en la raíz). Render propone el servicio web `appharness` con plan gratuito.
4. Configura las variables que el blueprint marca como `sync: false`:

| Variable | Valor |
|---|---|
| `DB_HOST` | Host del clúster TiDB, sin `https://` |
| `DB_PORT` | `4000`, o el puerto indicado por TiDB |
| `DB_USER` | Usuario de TiDB |
| `DB_PASSWORD` | Contraseña de TiDB |
| `ADMIN_EMAIL` | Correo del administrador inicial |
| `ADMIN_PASSWORD` | Contraseña inicial de 10+ caracteres |
Los valores restantes ya vienen en `render.yaml`: `NODE_ENV=production`, `NODE_VERSION=24`, `DB_SSL=true`, `DB_NAME=appharness`, `DB_CREATE=true`, `DB_CONNECTION_LIMIT=5` y `ADMIN_NAME=Administrador` (puedes cambiarlo después).

5. Pulsa **Deploy Blueprint** y espera el primer despliegue. El comando de inicio es:

```text
pnpm db:migrate
pnpm db:seed
pnpm admin:bootstrap
pnpm --filter appharness-api start
```

`admin:bootstrap` crea el primer administrador **solo si no existe ningún usuario**. En redeploys posteriores no modifica contraseñas.

6. Abre la URL pública de Render. En el despliegue actual es `https://appharness.onrender.com`. El origen de producción se toma de `RENDER_EXTERNAL_URL` automáticamente.
7. Inicia sesión con el administrador configurado. Después del primer acceso, puedes eliminar `ADMIN_PASSWORD` del entorno de Render si prefieres no conservar la contraseña inicial; futuros despliegues no la necesitan mientras exista al menos un usuario. Si usas un dominio propio, define `APP_ORIGIN` con el origen exacto `https://tu-dominio`.

### Notas de Render Free

- El servicio se suspende tras unos 15 minutos sin tráfico y el siguiente acceso puede tardar unos 50 segundos o más.
- El disco local es efímero; AppHarness guarda los adjuntos en la base, no en el disco del servicio.
- El workspace gratuito tiene un límite mensual de horas de instancia. Un solo servicio es adecuado para uso personal intermitente.
- El servicio incluido en `render.yaml` no crea la base de datos; esta vive en TiDB.

## 4. Variable `APP_ORIGIN`

La validación de origen de las operaciones que modifican datos usa `APP_ORIGIN`. En Render, si no se define, se usa `RENDER_EXTERNAL_URL`. Define `APP_ORIGIN` explícitamente cuando:

- uses un dominio personalizado;
- publiques el frontend en otro origen (no es la configuración recomendada);
- el proxy cambie la URL pública.

Debe ser el origen exacto que ve el navegador, por ejemplo `https://appharness.midominio.com`, sin barra final ni ruta. Un valor incorrecto produce error `ORIGEN_NO_PERMITIDO` al iniciar sesión o guardar cambios.

## 5. Variables de entorno de producción

| Variable | Obligatoria | Nota |
|---|---|---|
| `NODE_ENV` | Sí | `production` |
| `PORT` | Definida por Render | Render la inyecta |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Sí | Datos de TiDB |
| `DB_SSL` | Sí | `true` en TiDB |
| `DB_SSL_REJECT_UNAUTHORIZED` | Recomendado `true` | No desactivar sin justificación |
| `DB_CREATE` | Según permisos | `true`; si el usuario no puede crear bases, crea `appharness` antes y usa `false` |
| `DB_CONNECTION_LIMIT` | Recomendado 5 | Pool pequeño |
| `APP_ORIGIN` | Opcional en Render | Obligatoria con dominio propio |
| `APP_TIMEZONE` | Recomendado | `America/Bogota` |
| `SESSION_TTL_DAYS` | Recomendado | `7` |
| `MAX_UPLOAD_MB` | Recomendado | `5` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Solo primer despliegue | Se usan si no existe ningún usuario |

El repositorio no contiene un `.env` real; solo `.env.example` con valores locales de ejemplo.

## 6. Actualización

1. Desarrolla y prueba localmente contra una base MySQL/MariaDB:

```powershell
pnpm test
```

2. Si cambia el esquema, añade una nueva migración `database/migrations/00N_descripcion.sql`. No modifiques una migración ya aplicada en producción.
3. Confirma los cambios y súbelos a `main`:

```powershell
git add .
git commit -m "feat: descripción del cambio"
git push origin main
```

4. En Render entra al servicio `appharness` → **Manual Deploy** → **Deploy latest commit** para publicar el código nuevo. Si además cambió `render.yaml`, ejecuta primero **Manual sync** en el Blueprint **AppHarness**. En la configuración actual el `push` no dispara auto-deploy.
5. Render reconstruye y ejecuta el comando de inicio. Antes del arranque se aplican migraciones pendientes y el seed idempotente. Un fallo en migración o arranque deja el despliegue marcado como fallido y la versión anterior sigue siendo la referencia para rollback desde el panel de Render.
6. Verifica `/api/v1/health` y las vistas principales después del despliegue.

**Rollback:** vuelve a desplegar un commit anterior desde Render. Las migraciones son forward-only; si una migración ya alteró la base, el rollback de código debe acompañarse de una migración/restauración compatible. Por eso las migraciones deben ser compatibles hacia atrás cuando sea posible.

## 7. Respaldo y recuperación

AppHarness no guarda presupuestos ni totales agregados, pero sí la información base y los adjuntos. Un respaldo completo debe incluir todas las tablas, incluidas `documento_archivos` y `auditoria`.

- Usa las copias/exportaciones que ofrezca tu plan de TiDB Cloud y verifica su retención.
- Alternativamente, exporta periódicamente con una herramienta compatible con MySQL (por ejemplo `mysqldump` o Dumpling) usando TLS y un usuario de solo lectura cuando sea posible.
- Guarda el respaldo fuera del mismo clúster y prueba una restauración antes de depender de él.
- Los archivos adjuntos están dentro de la base; no hay que respaldar un disco de Render.

La recuperación se realiza importando el respaldo en una base nueva, apuntando las variables `DB_*` a ella y redesplegando. No ejecutes pruebas destructivas sobre la base restaurada.

## 8. Diagnóstico rápido

| Síntoma | Revisión |
|---|---|
| Error 403 `ORIGEN_NO_PERMITIDO` | `APP_ORIGIN` debe coincidir con el origen exacto del navegador, sin barra final. |
| La página tarda ~1 minuto en abrir | Suspensión por inactividad del plan gratuito de Render. |
| Error de conexión/TLS a TiDB | Host, puerto 4000, usuario, contraseña, `DB_SSL=true`, reloj del sistema y reglas de acceso público. |
| Login imposible tras el primer deploy | El primer administrador no se creó: revisa `ADMIN_EMAIL` y `ADMIN_PASSWORD` en el primer despliegue o ejecuta `admin:create` con acceso al entorno. |
| Adjunto rechazado | Debe ser PDF, JPG, PNG o WebP válido y no superar `MAX_UPLOAD_MB`. |
| Error de permisos al migrar | Crea la base manualmente en TiDB, asigna permisos al usuario y usa `DB_CREATE=false`. |
| Cambios no visibles | Render debe haber terminado el nuevo despliegue; revisa logs y `/api/v1/health`. |

## 9. Alternativas de hospedaje

La aplicación solo necesita un runtime Node 24 con `pnpm`, una base MySQL-compatible con TLS y capacidad de servir HTTP. Puede ejecutarse en otro proveedor de planes gratuitos o de pago ajustando variables de entorno. Evita servicios con disco efímero sin base gestionada y ten en cuenta las políticas de cookies si separas frontend y API en dominios distintos.
