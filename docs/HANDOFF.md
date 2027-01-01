# Entrega

## Dónde está cada cosa
`src/app` rutas por rol; `src/modules/<dominio>` lógica, acciones y piezas; `src/shared` lo común; `src/estilos` sistema visual; `supabase/migrations` esquema consolidado; `supabase/tests/database` pgTAP; `tests/e2e` navegador; `scripts/demo` demostración; `scripts/pila-local` base sin Docker.

## Cuentas de demostración
`<usuario>@hope.test`: `general`, `tata`, `ursu`, `ivan` y `mariana` (entrenadores), `beto` (mecánico que cotiza), `nico` (mecánico), `ximena` (adulta), `familia` (dos menores), `oscar`, `trevino`, `daniela`, `andrea`. Comparten una contraseña generada que no está en Git: en local vive en `.env.demo`.

## Separación Tata / Ursu, en cinco capas
1. Cada registro de dinero tiene `area_id`; las claves foráneas `(id, area_id)` impiden aplicar un pago de un área a un cargo de otra.
2. RLS por áreas visibles del administrador.
3. Las funciones de escritura comprueban actor, módulo y nivel (consulta o gestión).
4. La interfaz fija el área activa y la valida en el servidor; la cookie no concede nada.
5. Exportaciones, tableros y automatismos reciben el área de forma explícita.

## Auditoría independiente (Codex u otra)
1. `scripts/pila-local/pila.sh iniciar && scripts/pila-local/pila.sh prueba`.
2. `npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e`.
3. Intentar romper: con la sesión de `ursu`, leer `cargos`, `pagos` y `movimientos_financieros` del equipo por la API REST; invocar `admin_cobrar` con `p_area` ajena; repetir claves de operación con otros datos; aprobar un presupuesto de otra cuenta; leer `alumno_medico` como entrenador o mecánico.
4. Revisar cada función `security definer`: `search_path = ''`, comprobación de actor antes de leer, y `execute` revocado a `anon` salvo las de invitación y enlace de contraseña (`consultar_*`, `aceptar_invitacion`, `usar_enlace_contrasena`). Las `servicio_*` son solo para la clave del servidor.
5. Contrastar un mes: cargos − aplicado = por cobrar; pagos validados = en caja + sin registrar + notas de crédito.

## Integraciones que necesitan a una persona
Meta (WhatsApp Business: token, número, plantillas aprobadas, webhook), cobro en línea, CFDI, Riders Republic/WooCommerce/SICAR. Nada de esto está conectado ni simulado como si lo estuviera.
