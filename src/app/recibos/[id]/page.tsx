import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { esUuid } from "../../../modules/academia/admin/validacion";
import { obtenerPago } from "../../../modules/finanzas/cobros/datos";
import { describirPeriodo, disponiblePago, numeroRecibo, textoMedio } from "../../../modules/finanzas/cobros/saldos";
import { formatearDia } from "../../../modules/finanzas/planes/vigencia";
import { ClubHeader } from "../../../shared/club-header";
import { formatUsd } from "../../../shared/format-usd";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

export const metadata: Metadata = { title: "Recibo | Leones FC" };

// Recibo interno de un pago validado. La familia que pagó y la administración
// lo ven; para cualquier otra sesión no existe. No es una factura.
export default async function ReciboPage({ params }: PageProps<"/recibos/[id]">) {
  const { id } = await params;
  if (!esUuid(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) notFound();
  const pago = await obtenerPago(supabase, id);
  if (!pago || !(pago.estado === "validado" || pago.estado === "anulado") || pago.recibo_numero === null || pago.importe_centavos === null) notFound();
  const anulado = pago.estado === "anulado";

  // Neto aplicado a cada cargo a la fecha: las correcciones restan.
  const porCargo = new Map<string, { descripcion: string; centavos: number }>();
  for (const a of pago.aplicaciones) {
    const actual = porCargo.get(a.cargo_id);
    const alumno = a.cargo?.alumno ? `${a.cargo.alumno.nombres} ${a.cargo.alumno.apellidos}` : "Alumno";
    const descripcion = a.cargo ? `${alumno} · ${a.cargo.plan_nombre} · ${describirPeriodo(a.cargo.periodo_desde, a.cargo.periodo_hasta)}` : alumno;
    porCargo.set(a.cargo_id, { descripcion, centavos: (actual?.centavos ?? 0) + a.importe_centavos });
  }
  const aplicados = [...porCargo.entries()].map(([cargoId, c]) => ({ cargoId, ...c })).filter((c) => c.centavos !== 0);

  return (
    <>
      <ClubHeader />
      <main className="shell admin-page receipt">
        <h1>
          Recibo {numeroRecibo(pago.recibo_numero)}
          {anulado ? <span className="status-tag pago-anulado">Anulado</span> : null}
        </h1>
        <p className="admin-lead">Recibo interno de Academia Leones FC. No es un comprobante tributario.</p>
        {anulado ? (
          <p className="receipt-anulado" role="note">
            Este recibo se anuló el {formatearFecha(pago.anulado_en!)} porque el pago se validó por error. No acredita ningún pago y no
            cubre ningún cargo.
          </p>
        ) : null}
        <dl className="receipt-data" aria-label="Datos del recibo">
          <div>
            <dt>Familia</dt>
            <dd>{pago.familia}</dd>
          </div>
          <div>
            <dt>Importe recibido</dt>
            <dd>{formatUsd(pago.importe_centavos)}</dd>
          </div>
          <div>
            <dt>Medio</dt>
            <dd>
              {textoMedio[pago.medio]}
              {pago.referencia ? ` · ${pago.referencia}` : ""}
            </dd>
          </div>
          <div>
            <dt>Fecha del pago</dt>
            <dd>{formatearDia(pago.fecha_pago)}</dd>
          </div>
          <div>
            <dt>Validado</dt>
            <dd>{formatearFecha(pago.revisado_en!)}</dd>
          </div>
          {anulado ? (
            <div>
              <dt>Anulado</dt>
              <dd>{formatearFecha(pago.anulado_en!)}</dd>
            </div>
          ) : null}
        </dl>
        <h2 className="section-title">Aplicación a la fecha</h2>
        {aplicados.length === 0 ? (
          <p className="empty-note">{anulado ? "Sin aplicaciones vigentes: se compensaron al anular el pago." : "Todavía no se aplicó a ningún cargo."}</p>
        ) : (
          <ul className="admin-history" aria-label="Aplicación del pago">
            {aplicados.map((c) => (
              <li key={c.cargoId}>
                <strong>{c.descripcion}</strong>
                <span>{formatUsd(c.centavos)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="receipt-total">
          Saldo a favor: <strong>{formatUsd(disponiblePago(pago, pago.aplicado))}</strong>
        </p>
      </main>
    </>
  );
}
