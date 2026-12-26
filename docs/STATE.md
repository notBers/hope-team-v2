# Estado

Rama `main`. Aplicación completa y probada en local (`QA_REPORT.md`).

## Siguiente paso exacto
1. El propietario importa el repositorio en Vercel como `hope-team-v2` y pone `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SECRET_KEY`.
2. Añadir las variables restantes de `DEPLOYMENT.md` y volver a desplegar.
3. Instalar la base alojada desde `/api/demo/instalacion`, subir las muestras y pasar los asesores de Supabase.
4. Comprobar commit publicado = `origin/main` y recorrer cada rol en el sitio.

## Bloqueos externos
- Vercel rechaza crear el proyecto con la conexión actual (403). El proyecto de Supabase ya existe y está vacío.

## Decisiones abiertas para el propietario
- Si Tata y Ursu deben ver el historial de cambios de las cuentas (hoy solo la administración general).
- Datos bancarios reales, precios, fotos de productos y del equipo.
