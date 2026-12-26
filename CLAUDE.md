# Hope Team V2 · instrucciones permanentes

Academia y equipo de MTB en México. Next.js 16 (App Router, Server Actions) + Supabase (PostgreSQL 17, RLS) + Tailwind solo como reset. Español de México en todo: código de dominio, textos y commits.
Lee antes de editar: `docs/STATE.md` (dónde vamos), `docs/SPEC.md` (qué hace y contrato de la base), `docs/DECISIONS.md`, `docs/DESIGN_SYSTEM.md`.

## Reglas que no se negocian
- Dinero en centavos enteros MXN. Se calcula en SQL; la interfaz solo muestra (`formatMxn`).
- Todo cargo, pago, movimiento, cuenta, plan, pedido, voucher y solicitud tiene `area_id`. Nunca se suman saldos de dos áreas sin mostrar cada una. Nada de `if (clave === "equipo")` para permisos: se usan módulos (`academia`, `tienda`, `taller`) y la base decide.
- Las tablas son de solo lectura para la sesión (RLS). Se escribe con funciones `security definer` que comprueban actor y área. La clave secreta solo se usa en el servidor para archivos y rutas `servicio_*`.
- Operaciones de dinero: clave de operación (uuid) generada al pintar el formulario; repetirla devuelve lo mismo.
- Nada financiero se borra: se anula o corrige con motivo.
- No hay asistencia, canchas, subgrupos ni casa hogar. No se reintroducen.
- No debilitar RLS, validaciones ni pruebas para que algo pase.
- No enviar mensajes reales ni usar credenciales de Leones.

## Comandos
- `scripts/pila-local/pila.sh iniciar|reset|prueba|psql|detener`: base y API locales sin Docker (`PILA_DIR` opcional).
- `npm run db:env` escribe `.env.local`. `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- `npm run demo`: repuebla los datos de demostración.

## Convenciones
- Páginas de administración con dinero: `const { supabase, area, puedeGestionar } = await exigirArea("/admin/...")`; con módulo: `exigirArea(ruta, "taller")`. Pasa siempre `p_area: area.id` a los RPC que lo aceptan y filtra las tablas con `.eq("area_id", area.id)`.
- Errores de negocio: código `P0001` con mensaje listo para mostrar; `42501` sin permiso; `HTM01` coincidencia de pago; `HTM02` la cuenta cambió.
- Títulos de página cortos (`metadata.title = "Pagos"`); la plantilla añade la marca.
