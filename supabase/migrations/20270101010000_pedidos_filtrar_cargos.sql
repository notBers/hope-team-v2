-- El join interno ya excluye los cargos sin pedido. Explicitarlo permite al
-- planificador descontar los miles de cargos de academia antes de estimar
-- las subconsultas por pedido y evita compilar un plan desproporcionado.
create or replace view public.pedidos_resumen with (security_invoker = true) as
select p.id, p.numero, privado.numero_pedido(p.numero) as numero_texto, p.familia_id, f.nombre as familia,
  p.estado, p.reserva, p.reserva_vence_en, p.total_centavos, p.confirmado_en, p.entregado_en, p.cancelado_en, p.motivo_cancelacion,
  p.cancelado_por_vencimiento, c.id as cargo_id, a.aplicado as aplicado_centavos,
  case when c.anulado_en is null then c.importe_centavos - a.aplicado else 0 end as pendiente_centavos,
  case
    when c.anulado_en is not null then 'anulado'
    when a.aplicado >= c.importe_centavos then 'pagado'
    when a.aplicado > 0 then 'parcial'
    else 'pendiente'
  end as pago,
  p.estado = 'confirmado' and p.reserva = 'reservada' and privado.reserva_vigente(p.id) as reserva_vigente,
  case
    when p.estado = 'entregado' and a.aplicado < c.importe_centavos then
      'Se entregó y el pago ya no lo cubre: revisa el pago anulado.'
    when p.estado = 'confirmado' and privado.cubierto_en(c.id) is not null and a.aplicado < c.importe_centavos then
      'El pago que lo cubría se anuló: confirma la transferencia antes de entregar.'
    -- Solo reservas liberadas por vencimiento, con una transferencia validada
    -- en la semana siguiente que todavía conserva saldo sin aplicar. Al
    -- aplicarla (al pedido repuesto o a otro cargo) el aviso desaparece.
    when p.estado = 'cancelado' and p.cancelado_por_vencimiento and exists (
      select 1 from public.pagos x where x.familia_id = p.familia_id and x.estado = 'validado' and x.revisado_en > p.cancelado_en
        and x.revisado_en <= p.cancelado_en + interval '7 days'
        and (select coalesce(sum(y.importe_centavos), 0) from public.aplicaciones_pago y where y.pago_id = x.id) < x.importe_centavos) then
      'Llegó una transferencia después de liberar la reserva: decide con la familia si se repone el pedido o queda como saldo a favor.'
  end as revision
from public.pedidos p
join public.familias f on f.id = p.familia_id
join public.cargos c on c.pedido_id = p.id and c.pedido_id is not null
cross join lateral (select coalesce(sum(ap.importe_centavos), 0)::integer as aplicado from public.aplicaciones_pago ap where ap.cargo_id = c.id) a;
