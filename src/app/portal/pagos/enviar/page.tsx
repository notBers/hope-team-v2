import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { esUuid } from "../../../../modules/academia/admin/validacion";
import { tiposAceptados } from "../../../../modules/documentos/archivo";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { destinosFamilia, listarFamiliasPropias } from "../../../../modules/finanzas/cobros/datos";
import { FormularioEnvio } from "../../../../modules/finanzas/cobros/formulario-envio";
import { hoyEnMexicoIso } from "../../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Enviar comprobante" };

const uno = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// Envío de un comprobante con su reparto. Primero se sabe a quién se le pagó
// (equipo o tienda y taller) y solo entonces se ven sus datos de pago y sus
// cargos. Se llega desde una cuenta (?area=), un cargo (?cargo=), un pedido de
// la tienda (?pedido=) o para corregir un comprobante observado (?corrige=).
export default async function EnviarComprobantePage({ searchParams }: PageProps<"/portal/pagos/enviar">) {
  const { supabase } = await exigirSesionFamiliar("/portal/pagos/enviar");
  const p = await searchParams;
  const familias = await listarFamiliasPropias(supabase);
  if (familias.length === 0) redirect("/portal/pagos");

  const id = (v: string | string[] | undefined) => {
    const texto = uno(v);
    return texto && esUuid(texto) ? texto : undefined;
  };
  const cargo = id(p.cargo);
  const pedido = id(p.pedido);
  const corrige = id(p.corrige);
  const areaPedida = id(p.area);
  const enlace = (extra: Record<string, string>) => {
    const q = new URLSearchParams();
    for (const [clave, v] of Object.entries({ cargo, pedido, corrige, area: areaPedida, ...extra })) if (v) q.set(clave, v);
    return `/portal/pagos/enviar?${q}`;
  };

  const familia = familias.find((f) => f.id === uno(p.familia)) ?? (familias.length === 1 ? familias[0] : null);
  if (!familia) {
    return (
      <main className="shell admin-page">
        <h1>Pagar con una transferencia</h1>
        <p className="admin-lead">¿De qué cuenta es el pago?</p>
        <ul className="envio-cuentas">
          {familias.map((f) => (
            <li key={f.id}>
              <Link className="secondary-action admin-button" href={enlace({ familia: f.id })}>
                {f.nombre}
              </Link>
            </li>
          ))}
        </ul>
      </main>
    );
  }

  const cuentas = await destinosFamilia(supabase, familia.id);
  let sustituye: { id: string; centavos: number; fecha: string; referencia: string | null; observacion: string | null } | null = null;
  let areaCorregida: string | undefined;
  if (corrige) {
    const { data } = await supabase
      .from("pagos")
      .select("id, area_id, importe_declarado_centavos, fecha_pago, referencia, estado, observacion")
      .eq("id", corrige)
      .eq("familia_id", familia.id)
      .eq("estado", "observado")
      .maybeSingle();
    if (data) {
      areaCorregida = data.area_id as string;
      sustituye = { id: data.id as string, centavos: data.importe_declarado_centavos as number, fecha: data.fecha_pago as string, referencia: data.referencia as string | null, observacion: data.observacion as string | null };
    }
  }
  const esMarcado = (c: { cargo_id: string; pedido_id: string | null }) => (cargo !== undefined && c.cargo_id === cargo) || (pedido !== undefined && c.pedido_id === pedido);
  // Una corrección se queda en el área del comprobante original.
  const cuenta =
    cuentas.find((c) => c.area.id === areaCorregida) ??
    cuentas.find((c) => c.area.id === areaPedida) ??
    cuentas.find((c) => c.cargos.some(esMarcado));

  if (!cuenta) {
    return (
      <main className="shell admin-page">
        <p className="breadcrumb">
          <Link href="/portal/pagos">Cuenta</Link> › Enviar comprobante
        </p>
        <h1>¿A quién le pagaste?</h1>
        <p className="admin-lead">Cada área tiene sus propios datos de pago. Elige la que recibió tu transferencia.</p>
        <ul className="renglones">
          {cuentas.map((c) => (
            <li key={c.area.id} data-area={c.area.clave}>
              <Link href={enlace({ familia: familia.id, area: c.area.id })}>
                <span>
                  {c.area.nombre} · {c.area.responsable}
                </span>
                <span className="cifra">Debes {formatMxn(c.cargos.reduce((t, d) => t + d.pendiente_centavos, 0))}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    );
  }

  const marcados = cuenta.cargos.filter(esMarcado).map((c) => c.cargo_id);
  const deuda = cuenta.cargos.reduce((t, c) => t + c.pendiente_centavos, 0);

  return (
    <main className="shell admin-page">
      <p className="breadcrumb">
        <Link href="/portal/pagos">Cuenta</Link> › Enviar comprobante
      </p>
      <h1>
        Pagar a {cuenta.area.nombre} · {cuenta.area.responsable}
      </h1>
      {familias.length > 1 ? <p className="admin-lead">Cuenta: {familia.nombre}</p> : null}
      {!areaCorregida ? (
        <p className="admin-fact">
          <Link className="enlace" href={`/portal/pagos/enviar?familia=${familia.id}`}>
            Le pagué a la otra área
          </Link>
        </p>
      ) : null}
      {sustituye ? (
        <div className="form-alert" role="note">
          <p>
            <strong>Estás corrigiendo un comprobante.</strong> La administración pidió: {sustituye.observacion ?? "revisar los datos"}. El anterior quedará
            reemplazado por este.
          </p>
        </div>
      ) : null}
      <section className="fin-instrucciones" aria-labelledby="datos-de-pago">
        <h2 id="datos-de-pago" className="section-title">
          Datos de pago
        </h2>
        <p>{cuenta.area.instrucciones_pago || `Pide los datos de pago a ${cuenta.area.responsable} antes de transferir.`}</p>
      </section>
      <dl className="resumen-compacto" aria-label="Tu cuenta con esta área">
        <div>
          <dt>Por pagar</dt>
          <dd>{formatMxn(deuda)}</dd>
        </div>
        {cuenta.en_revision_centavos > 0 ? (
          <div>
            <dt>Comprobantes en revisión</dt>
            <dd>{formatMxn(cuenta.en_revision_centavos)}</dd>
          </div>
        ) : null}
        {cuenta.credito_centavos > 0 ? (
          <div>
            <dt>A favor</dt>
            <dd>{formatMxn(cuenta.credito_centavos)}</dd>
          </div>
        ) : null}
      </dl>
      <FormularioEnvio
        key={cuenta.area.id}
        familiaId={familia.id}
        areaId={cuenta.area.id}
        destinos={cuenta.cargos}
        hoy={hoyEnMexicoIso()}
        clave={randomUUID()}
        tiposAceptados={tiposAceptados}
        marcados={marcados}
        sustituye={sustituye}
      />
    </main>
  );
}
