# Despliegue

## Servicios
- GitHub `notBers/hope-team-v2` (privado), rama `main`.
- Supabase `hope-team-v2` (`tjkldjlnpyuevuwlfynr`, us-west-2, plan gratuito). Independiente de Leones.
- Vercel: proyecto `hope-team-v2`, importado desde el repositorio. Cada push a `main` publica.

## Variables en Vercel
| Variable | Origen |
|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Públicas, del proyecto |
| `SUPABASE_SECRET_KEY` | Panel de Supabase. Solo servidor. La pone el propietario |
| `PROGRAMADOR_EMISION_SECRETO`, `WA_PROGRAMADOR_SECRETO` | Aleatorias, 32 bytes o más |
| `WA_APP_SECRET`, `WA_VERIFY_TOKEN`, `WA_TEST_PHONE_NUMBER_ID=0` | Aleatorias y cero mientras no haya Meta |
| `DEMO_ACTIVA=1` | Solo en la demostración. Quitar para operar |

## Instalar la base
La base descarga los guiones del commit desplegado desde `/api/demo/instalacion` (requiere `DEMO_ACTIVA=1` y el secreto del programador) y los ejecuta en orden. También se puede con la CLI: `supabase link` y `supabase db push`.
1. `create extension http with schema extensions;`
2. Leer la lista, ejecutar cada migración y anotarla en `supabase_migrations.schema_migrations`.
3. `limpiar.sql` y `datos.sql`, sustituyendo `__CLAVE__` por una contraseña generada.
4. `POST /api/demo/archivos` sube las imágenes de muestra.

## Ajustes de Auth
Desactivar el registro público («Allow new users to sign up») y fijar Site URL con el dominio de Vercel. La aplicación no necesita registro: las cuentas nacen por invitación.

## Comprobación
Commit de Vercel = `git rev-parse origin/main`; `/acceso` responde 200; una ruta privada sin sesión redirige; `/api/demo/instalacion` sin secreto responde 401; asesores de seguridad de Supabase sin errores.

## Pasar a operación real
1. Ejecutar `scripts/demo/limpiar.sql` (se niega si encuentra cuentas reales) y borrar los archivos de los buckets.
2. Quitar `DEMO_ACTIVA`. Crear la primera cuenta general desde el panel de Auth y su fila en `administradores` con `general = true`; el resto entra por invitación.
3. Escribir las instrucciones de pago reales de cada área en Administración general.
4. Activar el cobro automático y programar la llamada diaria a `/api/programador/emision` con el secreto (pg_cron + pg_net o Vercel Cron).
5. Contratar respaldos: el plan gratuito de Supabase pausa proyectos inactivos y no guarda copias diarias.
