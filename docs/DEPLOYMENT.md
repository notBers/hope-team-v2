# Despliegue

## Servicios
- GitHub `notBers/hope-team-v2`, rama `main`. Nunca se guardan aquí datos de alumnos ni claves.
- Supabase `hope-team-v2` (`tjkldjlnpyuevuwlfynr`, us-west-2, plan gratuito). Independiente de Leones.
- Vercel: proyecto `hope-team-v2`, plan gratuito. Cada push a `main` publica.

## Variables en Vercel
| Variable | Uso |
|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Obligatorias, públicas |
| `SUPABASE_SECRET_KEY` | Obligatoria, solo servidor. La pone el propietario |
| `URL_APLICACION` | Dirección que llevan los enlaces de los correos. Sin ella se usa el dominio de producción de Vercel |
| `GMAIL_USUARIO`, `GMAIL_CLAVE_APP` | Envío de correos con Gmail. Las pone el propietario |
| `RESEND_API_KEY`, `RESEND_DOMINIO` | Envío con Resend. Manda sobre Gmail cuando están las dos |
| `CRON_SECRET` | Protege el repaso diario de la cola de correos (`/api/correo/cola`) |
| `WHATSAPP_ACTIVO=1` y las `WA_*` | Opcionales: muestran WhatsApp y la cola de envíos |

`DEMO_ACTIVA` es solo para pruebas locales. En producción la ruta de muestras responde 404 aunque exista la variable.

## Cambios en la base
Aplicar primero la migración nueva (`supabase db push` o el conector) y después publicar el código. Anotarla en `supabase_migrations.schema_migrations` con la versión del archivo.

## Tareas automáticas
Las ejecuta la propia base con `pg_cron`; no necesitan secretos ni Vercel.
| Tarea | Cuándo (Ciudad de México) |
|---|---|
| `hope-tarea-diaria`: reservas vencidas y cobro automático | 6:00 y repaso a las 9:00 |
| `hope-reservas`: libera reservas de la tienda | Cada hora |
| `hope-limpiar-historial`: borra el registro de tareas de más de 30 días | Domingos |

El cobro respeta la pausa de Administración general, Áreas. Repetirlo no duplica cargos. Revisión: `select * from cron.job_run_details order by start_time desc limit 10`.

Aparte, `vercel.json` repasa una vez al día la cola de correos. Los envíos normales no esperan a esa tarea.

## Accesos
- El registro público está cerrado en la base (`altas_solo_por_invitacion`). Las cuentas nacen al aceptar una invitación.
- Contraseñas: Administración, Accesos crea un enlace de un solo uso (48 horas). La persona puede cambiarla desde su cuenta.
- Si nadie de la administración general puede entrar, se crea una invitación general por SQL (`invitaciones`, con `personal.general = true`).

## Crecer
- **Dominio propio:** comprarlo, añadirlo en Vercel, Settings, Domains, y apuntar el DNS. El dominio `vercel.app` sigue funcionando. Los pasos completos, con el correo, están en [CORREO.md](CORREO.md).
- **Base de datos:** Supabase Pro en el mismo proyecto. No hay migración ni corte: añade copias diarias y quita la pausa por inactividad.
- **Servidor:** Vercel Pro en el mismo equipo. El plan gratuito es para uso no comercial.

## Comprobación
Commit de Vercel = `git rev-parse origin/main`; `/acceso` responde 200; una ruta privada sin sesión redirige; asesores de Supabase sin errores nuevos; tareas de `cron.job` activas.
