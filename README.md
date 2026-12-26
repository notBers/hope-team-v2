# Leones FC

Prototipo de la academia. `/` es una pantalla de muestra con datos ficticios y funciona sin base de datos. El acceso de familias (`/acceso`, `/familia/...`) y la administración de academia (`/admin/...`) usan un Supabase local con datos sintéticos.

## Arranque local

Usa Node 24.22.3 y npm 11.19.1. Ejecuta desde la raíz del repositorio.

```sh
npm ci
npm run dev
```

Abre `http://localhost:3000`. En el entorno en la nube puedes iniciar con `npm run dev -- --hostname 0.0.0.0`.

## Acceso de prueba con Supabase local

Requiere Docker en ejecución. La instancia local genera sus propias claves y no requiere cuenta de Supabase. Si el registro de imágenes de Supabase no es accesible, `SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io npm run db:start` descarga las mismas imágenes de Docker Hub.

```sh
npm run db:start   # base, API y Auth locales; aplica migraciones y supabase/seed.sql
npm run db:env     # escribe .env.local con la URL y las claves locales
npm run dev
```

Entra en `http://localhost:3000/acceso` con `familia.andrade@ejemplo.test` (dos alumnos) o `familia.benitez@ejemplo.test` (un alumno). La contraseña de prueba de ambas está en `supabase/seed.sql` y solo existe en la base local. `familia.carrera@ejemplo.test` empieza sin alumnos.

La administración entra en `http://localhost:3000/admin/acceso` con `administracion@ejemplo.test` y la misma contraseña de prueba. Desde ahí se crean y corrigen alumnos, se vinculan a familias, se matriculan o cambian de grupo, se archivan y restauran, y se editan categorías y grupos. `npm run db:reset` reconstruye la base desde cero y `npm run db:stop` la detiene.

En **Familias** la administración crea una invitación para un correo nuevo y copia el enlace `/invitacion/...`, que sirve una sola vez y caduca a los 7 días. No se envía correo. La familia sube documentos en **Documentos** (PDF, JPG o PNG, hasta 4 MB) y la administración los aprueba o pide una corrección en su bandeja de **Documentos**. Los archivos están en el bucket privado `documentos-familias`. El servidor usa `SUPABASE_SECRET_KEY` únicamente después de comprobar la sesión y los permisos. En una instancia alojada, configura esa clave como variable exclusiva del servidor del entorno autorizado, sin el prefijo `NEXT_PUBLIC_`. La CLI genera la clave local con `npm run db:env`.

En **Documentos** la familia también carga la **foto de perfil** de cada alumno (JPG, PNG o WebP, hasta 4 MB), la encuadra en vertical y la sustituye o la retira cuando quiere. El servidor la recorta en 3:4, la reduce a un máximo de 480 × 640 px y la guarda como JPEG sin metadatos en el bucket privado `fotos-perfil`. Se ve en la ficha familiar y en la administrativa por `/fotos/<versión>`, que solo sirve la versión vigente a quien tiene vínculo vigente o es administración. La administración retira una foto con motivo desde la ficha del alumno.

En **Planes** la administración edita planes y servicios, programa tarifas desde hoy o una fecha futura y anula con motivo una tarifa que aún no rige. En la ficha del alumno se asigna su plan y se registran becas, descuentos de hermanos, acuerdos o excepciones con motivo y fechas. Los porcentajes de hermanos y la acumulación se anotan como reglas pendientes y no se aplican.

En la ficha del alumno, la sección **Cargos** emite el cargo de un plan para un período. Sin importe, la base lo calcula con la tarifa y el beneficio; si depende de una regla no confirmada, pide importe y motivo. La familia ve en **Pagos** el plan y los cargos de sus alumnos y envía comprobantes, que se guardan en el bucket privado `comprobantes-pagos`. La administración los valida en **Pagos**, registra pagos recibidos, aplica todo o parte a los cargos y corrige una aplicación con un movimiento compensatorio. Lo no aplicado queda como saldo a favor y cada pago validado tiene un recibo interno en `/recibos/...`.

En **Calendario** la administración programa entrenamientos y partidos de un grupo, sueltos o como serie semanal, con cancha y responsable, en hora de Quito. Desde la ficha de una sesión cambia solo esa fecha o esa y las siguientes de la serie, la cancela con un motivo o la restaura; cada cambio queda en su historial y las sesiones que ya empezaron no se tocan. Las canchas y los responsables se editan en **Canchas y responsables**. La familia ve en **Calendario** las sesiones de los grupos de sus hijos. El responsable de prueba `entrenador.ruiz@ejemplo.test` entra en `http://localhost:3000/entrenador/acceso` con la misma contraseña y ve solo sus sesiones. `entrenadora.vega@ejemplo.test` es otra responsable de prueba.

Desde la agenda, el responsable abre una sesión para escribir su plan y tomar asistencia cuando empieza: presente, tarde, ausente o ausencia justificada, con una nota interna opcional. Puede guardar una parte de la lista y completarla después, y añadir como invitado a un alumno de otro grupo sin cambiar su grupo. Cambiar una marca guardada pide un motivo y queda en el historial con autor y hora. La administración ve y corrige lo mismo desde la ficha de la sesión. La familia ve en **Asistencia** las marcas de sus hijos de las últimas ocho semanas, sin notas internas.

En **Avisos** la administración escribe un borrador para toda la academia, una categoría, un grupo o una familia, revisa la vista previa con el texto y las familias destinatarias según los vínculos vigentes y lo publica. La audiencia queda guardada y la familia lo lee en **Avisos**; la administración ve quién lo abrió. Cada publicación deja un envío por familia en la **Cola de envíos**, que también recibe recordatorios de pago con texto de prueba. El canal es simulado: no sale ningún mensaje. Desde la cola se pausa y reanuda, se procesa un lote (con la opción de simular un fallo), se adelanta un reintento y se ve cada intento con su hora y resultado.

En **Caja y bancos** la administración ve el saldo de cada cuenta, registra en la caja o el banco cada pago validado (una sola vez, aunque se aplique a varios cargos) y anota otros ingresos y gastos. Un error se corrige desde la ficha del movimiento: se revierte y, si hace falta, se registra el dato correcto, sin borrar nada. En **Reportes** elige una fecha de corte, comprueba que los pagos validados cuadren con caja y banco y descarga un Excel con resumen, movimientos, cargos, saldos y pagos sin registrar. Las cuentas «Caja de oficina» y «Banco del club» son ficticias.

## Manual e importación en seco

**WhatsApp** funciona en modo simulación sin credenciales: ningún mensaje sale del servidor y producción está deshabilitada. `npm run db:env` genera los secretos locales del webhook. La [guía de WhatsApp](Leones_FC_Kit_Colaboracion/docs/WHATSAPP.md) explica la configuración de Meta, las variables, las pruebas con `npm run whatsapp:diagnostico` y `npm run whatsapp:prueba`, los costos, la operación y el apagado.

El [manual del piloto](Leones_FC_Kit_Colaboracion/docs/manual/MANUAL.md) explica cada perfil con capturas y datos de demostración. Para revisar una lista inicial de familias, completa la [plantilla CSV](Leones_FC_Kit_Colaboracion/docs/importacion/plantilla-familias.csv) y ejecuta `npm run importacion:prueba -- archivo.csv` con el Supabase local en marcha. Solo lee: informa cuántas familias, alumnos e invitaciones se crearían y qué filas tienen duplicados o errores.

## Comprobaciones

```sh
npm run context
npm run lint
npm run typecheck
npm test
npm run db:start
npm run test:db
npm run test:migracion
npm run db:env
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright arranca la compilación local en el puerto 3100 y guarda capturas en `test-results/`. El recorrido de listados (T016) carga datos ficticios con identificadores fijos (220 alumnos, 60 familias y 90 documentos) que quedan en la base local hasta `npm run db:reset`. En la máquina de Codex se puede usar el Chromium instalado con `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e`. En Linux, si faltan librerías del sistema y tienes permisos para instalarlas, usa `npx playwright install --with-deps chromium`.

`src/app` contiene las rutas. `src/modules` contiene la academia (alumnos y administración), la cuenta (acceso, sesión e invitaciones), los documentos, los planes, beneficios, cargos y pagos (`finanzas`), la caja, el banco y el Excel (`finanzas/caja`), los avisos y la cola de envíos (`comunicacion`) y la actividad. `src/shared` contiene el formato de importes, la cabecera y los clientes de Supabase. `supabase/` contiene configuración, migraciones, datos sintéticos y pruebas pgTAP. El escudo transparente proviene de la página 3 del Manual de Imagen, y las tipografías se sirven localmente.

## Continuación

Lee el [estado](Leones_FC_Kit_Colaboracion/docs/STATE.md) y la [tarea activa](Leones_FC_Kit_Colaboracion/docs/tasks/T012.md). Codex y Claude pueden comparar la salida de `npm run context` desde la raíz del mismo commit. La salida identifica el commit, la revisión y las huellas de los archivos compartidos.
