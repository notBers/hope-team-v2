import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatearFecha } from "../../../modules/academia/admin/vigencia";
import { esUuid } from "../../../modules/academia/admin/validacion";
import { BotonImprimir } from "../../../modules/finanzas/cobros/boton-imprimir";
import { devolucionesDePago, obtenerPago } from "../../../modules/finanzas/cobros/datos";
import { describirPeriodo, disponiblePago, numeroRecibo, textoMedio } from "../../../modules/finanzas/cobros/saldos";
import { formatearDia } from "../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../shared/format-mxn";
import { Marca } from "../../../shared/marca";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

export const metadata: Metadata = { title: "Recibo" };

// Recibo interno de un pago validado, o de una nota de crédito. La cuenta que
// pagó y la administración del área lo ven; para cualquier otra sesión no existe. No es una factura.
export default async function ReciboPage({ params }: PageProps<"/recibos/[id]">) {
  const { id } = await params;
  if (!esUuid(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) notFound();
  const pago = await obtenerPago(supabase, id);
  if (!pago || !(pago.estado === "validado" || pago.estado === "anulado") || pago.recibo_numero === null || pago.importe_centavos === null) notFound();
  const anulado = pago.estado === "anulado";
  const nota = pago.medio === "nota_credito";
  const titulo = nota ? "Nota de crédito" : "Recibo";
  const [area, devoluciones] = await Promise.all([
    supabase.from("areas_financieras").select("nombre, responsable").eq("id", pago.area_id).maybeSingle(),
    devolucionesDePago(supabase, pago.id),
  ]);
  if (area.error) throw new Error(`No se pudo leer el área: ${area.error.message}`);
  const devueltas = devoluciones.filter((d) => !d.anulada_en);

  // Neto aplicado a cada cargo a la fecha: las correcciones restan.
  const porCargo = new Map<string, { descripcion: string; centavos: number }>();
  for (const a of pago.aplicaciones) {
    const actual = porCargo.get(a.cargo_id);
    const c = a.cargo;
    // Solo las mensualidades son de un alumno y de un periodo.
    const descripcion = !c
      ? "Cargo"
      : c.origen === "academia"
        ? [c.alumno ? `${c.alumno.nombres} ${c.alumno.apellidos}` : null, c.plan_nombre, describirPeriodo(c.periodo_desde, c.periodo_hasta)].filter(Boolean).join(" · ")
        : c.plan_nombre;
    porCargo.set(a.cargo_id, { descripcion, centavos: (actual?.centavos ?? 0) + a.importe_centavos });
  }
  const aplicados = [...porCargo.entries()].map(([cargoId, c]) => ({ cargoId, ...c })).filter((c) => c.centavos !== 0);

  return (
    <main className="shell admin-page receipt">
      <header className="fin-recibo-cabeza">
        <Marca />
        <p>
          <strong>{area.data?.nombre}</strong>
          <span>{area.data?.responsable}</span>
        </p>
      </header>
      <div className="encabezado">
        <h1>
          {titulo} {numeroRecibo(pago.recibo_numero)}
        </h1>
        <div className="encabezado-acciones">
          {anulado ? <span className="status-tag pago-anulado">Anulado</span> : null}
          <BotonImprimir />
        </div>
      </div>
      {anulado ? (
        <p className="receipt-anulado" role="note">
          Este comprobante se anuló el {formatearFecha(pago.anulado_en!)}. No acredita ningún pago y no cubre ningún cargo.
        </p>
      ) : null}
      <dl className="fin-datos" aria-label={`Datos de la ${nota ? "nota de crédito" : "operación"}`}>
        <div>
          <dt>Cuenta</dt>
          <dd>{pago.familia}</dd>
        </div>
        <div>
          <dt>{nota ? "Importe acreditado" : "Importe recibido"}</dt>
          <dd className="cifra">{formatMxn(pago.importe_centavos)}</dd>
        </div>
        <div>
          <dt>{nota ? "Motivo" : "Medio"}</dt>
          <dd>
            {nota ? (pago.referencia ?? "Sin motivo anotado") : textoMedio[pago.medio]}
            {!nota && pago.referencia ? ` · ${pago.referencia}` : ""}
          </dd>
        </div>
        <div>
          <dt>{nota ? "Fecha" : "Fecha del pago"}</dt>
          <dd>{formatearDia(pago.fecha_pago)}</dd>
        </div>
        {pago.revisado_en ? (
          <div>
            <dt>Validado</dt>
            <dd>{formatearFecha(pago.revisado_en)}</dd>
          </div>
        ) : null}
      </dl>
      <h2 className="section-title">Aplicado a</h2>
      {aplicados.length === 0 ? (
        <p className="empty-note">{anulado ? "Sin aplicaciones vigentes: se compensaron al anular." : "Todavía no se aplicó a ningún cargo."}</p>
      ) : (
        <ul className="renglones" aria-label="Aplicación">
          {aplicados.map((c) => (
            <li key={c.cargoId}>
              <div>
                <span>{c.descripcion}</span>
                <span className="cifra">{formatMxn(c.centavos)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {devueltas.length > 0 ? (
        <>
          <h2 className="section-title">Dinero devuelto</h2>
          <ul className="renglones" aria-label="Devoluciones">
            {devueltas.map((d) => (
              <li key={d.id}>
                <div>
                  <span>
                    {formatearDia(d.fecha)} · {d.motivo}
                  </span>
                  <span className="cifra">{formatMxn(d.importe_centavos)}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="receipt-total">
        Saldo a favor: <strong className="cifra">{formatMxn(disponiblePago(pago, pago.aplicado))}</strong>
      </p>
      <p className="admin-fact">Comprobante interno. No es factura fiscal.</p>
    </main>
  );
}
