-- T027 (PR D): retira las dos entradas antiguas que permitían cobrar sin el
-- cierre único de la PR A.
--
-- · admin_validar_pago validaba un comprobante sin reparto ni asiento. Desde
--   la PR B la revisión usa admin_cerrar_comprobante, también para los
--   comprobantes anteriores a T027 («Sin propuesta anterior»).
-- · admin_registrar_pago registraba un pago de oficina sin reparto y sin elegir
--   cuenta o motivo. La pantalla usa admin_cobrar desde la PR B.
--
-- Las dos funciones siguen existiendo: admin_cobrar y admin_cerrar_comprobante
-- las componen dentro de su transacción (SECURITY DEFINER, como propietario),
-- de modo que su lógica de coincidencias, bloqueo y recibo no cambia. Solo
-- dejan de poder llamarse desde el navegador o desde una versión antigua de la
-- aplicación.
--
-- Se conservan, porque operan sobre dinero ya validado y no cierran
-- comprobantes: aplicar el disponible de un pago (admin_aplicar_pago), aplicar
-- saldo a favor (admin_aplicar_saldo, admin_aplicar_credito), corregir una
-- aplicación, observar, anular, reasignar y registrar en caja un pago sin
-- asiento.
--
-- Migración aditiva: no toca datos. Reversión: volver a conceder EXECUTE a
-- authenticated sobre las dos funciones.

revoke execute on function public.admin_validar_pago(uuid, integer, text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text) from public, anon, authenticated, service_role;

comment on function public.admin_validar_pago(uuid, integer, text) is
  'Interna desde T027 D: la compone admin_cerrar_comprobante. No se concede a clientes.';
comment on function public.admin_registrar_pago(uuid, integer, date, text, text, uuid, text) is
  'Interna desde T027 D: la compone admin_cobrar. No se concede a clientes.';
