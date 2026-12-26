import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { esUuid } from "../../../../modules/academia/admin/validacion";
import { tiposAceptados } from "../../../../modules/documentos/archivo";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { destinosFamilia, listarFamiliasPropias } from "../../../../modules/finanzas/cobros/datos";
import { FormularioEnvio } from "../../../../modules/finanzas/cobros/formulario-envio";
import { textoDolares } from "../../../../modules/finanzas/cobros/reparto";
import { hoyEnQuito } from "../../../../modules/finanzas/planes/vigencia";

export const metadata: Metadata = { title: "Enviar comprobante | Leones FC" };

const uno = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// Envío de un comprobante con su reparto (T027, PR B). Se puede llegar desde un
// cargo (?cargo=), desde un pedido de la tienda (?pedido=) o para corregir un
// comprobante observado (?corrige=).
export default async function EnviarComprobantePage({ searchParams }: PageProps<"/familia/pagos/enviar">) {
  const { supabase } = await exigirSesionFamiliar("/familia/pagos/enviar");
  const p = await searchParams;
  const familias = await listarFamiliasPropias(supabase);
  if (familias.length === 0) redirect("/familia/pagos");
  const pedida = uno(p.familia);
  const familia = familias.find((f) => f.id === pedida) ?? (familias.length === 1 ? familias[0] : null);
  if (!familia) {
    return (
      <main className="shell admin-page">
        <h1>Pagar con una transferencia</h1>
        <p className="admin-lead">¿De qué cuenta familiar es el pago?</p>
        <ul className="document-list">
          {familias.map((f) => (
            <li key={f.id}>
              <Link className="secondary-action admin-button" href={`/familia/pagos/enviar?${new URLSearchParams({ familia: f.id, ...(uno(p.cargo) ? { cargo: uno(p.cargo)! } : {}), ...(uno(p.pedido) ? { pedido: uno(p.pedido)! } : {}) })}`}>{f.nombre}</Link>
            </li>
          ))}
        </ul>
      </main>
    );
  }
  const cuenta = await destinosFamilia(supabase, familia.id);
  const cargo = uno(p.cargo);
  const pedido = uno(p.pedido);
  const marcados = cuenta.cargos
    .filter((c) => (cargo && esUuid(cargo) && c.cargo_id === cargo) || (pedido && esUuid(pedido) && c.pedido_id === pedido))
    .map((c) => c.cargo_id);
  const corrige = uno(p.corrige);
  let sustituye: { id: string; centavos: number; fecha: string; referencia: string | null; observacion: string | null } | null = null;
  if (corrige && esUuid(corrige)) {
    const { data } = await supabase
      .from("pagos")
      .select("id, importe_declarado_centavos, fecha_pago, referencia, estado, observacion")
      .eq("id", corrige)
      .eq("familia_id", familia.id)
      .eq("estado", "observado")
      .maybeSingle();
    if (data) sustituye = { id: data.id as string, centavos: data.importe_declarado_centavos as number, fecha: data.fecha_pago as string, referencia: data.referencia as string | null, observacion: data.observacion as string | null };
  }
  const deuda = cuenta.cargos.reduce((s, c) => s + c.pendiente_centavos, 0);

  return (
    <main className="shell admin-page">
      <p className="breadcrumb"><Link href="/familia/pagos">Pagos</Link> › Enviar comprobante</p>
      <h1>Pagar con una transferencia</h1>
      {familias.length > 1 ? <p className="admin-lead">Cuenta: {familia.nombre}</p> : null}
      {sustituye ? (
        <div className="form-alert" role="note">
          <p><strong>Estás corrigiendo un comprobante.</strong> La administración pidió: {sustituye.observacion ?? "revisar los datos"}. El anterior quedará reemplazado por este.</p>
        </div>
      ) : null}
      <dl className="resumen-compacto" aria-label="Tu cuenta">
        <div><dt>Por pagar</dt><dd>USD {textoDolares(deuda)}</dd></div>
        {cuenta.en_revision_centavos > 0 ? <div><dt>Comprobantes en revisión</dt><dd>USD {textoDolares(cuenta.en_revision_centavos)}</dd></div> : null}
        {cuenta.credito_centavos > 0 ? <div><dt>Saldo a favor</dt><dd>USD {textoDolares(cuenta.credito_centavos)}</dd></div> : null}
      </dl>
      <FormularioEnvio familiaId={familia.id} destinos={cuenta.cargos} hoy={hoyEnQuito()} clave={randomUUID()} tiposAceptados={tiposAceptados} marcados={marcados} sustituye={sustituye} />
    </main>
  );
}
