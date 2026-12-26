import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { esUuid } from "../../../../../modules/academia/admin/validacion";
import { exigirArea } from "../../../../../modules/areas/areas";
import { Encabezado } from "../../../../../modules/finanzas/encabezado";
import { listarCuentas } from "../../../../../modules/finanzas/caja/datos";
import { aplicarCredito, cobrarEnOficina } from "../../../../../modules/finanzas/cobros/acciones-cobro";
import { vistaCobro } from "../../../../../modules/finanzas/cobros/datos";
import { formatMxn } from "../../../../../shared/format-mxn";
import { RevisionCobro } from "../../../../../modules/finanzas/cobros/revision-cobro";
import { hoyEnMexicoIso } from "../../../../../modules/finanzas/planes/vigencia";

export const metadata: Metadata = { title: "Registrar pago" };

// Pago recibido en oficina y saldo a favor de una cuenta en un área, con el mismo
// reparto que la revisión de comprobantes (T027, PR B).
export default async function CobrarPage({ searchParams }: PageProps<"/admin/pagos/cobrar">) {
  const { familia, hecho, importe } = await searchParams;
  const { supabase, area, puedeGestionar } = await exigirArea("/admin/pagos/cobrar");
  if (!puedeGestionar || typeof familia !== "string" || !esUuid(familia)) notFound();
  const [vista, cuentas] = await Promise.all([vistaCobro(supabase, familia, null, area.id), listarCuentas(supabase, area.id)]);
  if (!vista.familia) notFound();
  const abiertas = cuentas.filter((c) => c.archivado_en === null).map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo }));
  const hoy = hoyEnMexicoIso();

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/pagos">
        Volver a pagos
      </Link>
      {hecho === "credito" ? (
        <section className="admin-card revision-hecha" role="status" aria-labelledby="credito-hecho">
          <h2 id="credito-hecho">Saldo a favor aplicado.</h2>
          <p>
            {typeof importe === "string" && /^\d{1,9}$/.test(importe) ? `Se aplicaron ${formatMxn(Number(importe))}. ` : ""}No se creó ningún ingreso ni recibo.
          </p>
        </section>
      ) : null}
      <Encabezado titulo={vista.familia.nombre} area={area} />
      <p className="admin-lead">
        {vista.en_revision_centavos > 0 ? `Tiene ${formatMxn(vista.en_revision_centavos)} en comprobantes por revisar. ` : ""}
        {vista.credito_centavos > 0 ? `Saldo a favor: ${formatMxn(vista.credito_centavos)}.` : "Sin saldo a favor."}
      </p>
      {vista.credito_centavos > 0 && vista.cargos.some((c) => c.estado === "vigente") ? (
        <section className="admin-card admin-block" aria-labelledby="credito-titulo">
          <h2 id="credito-titulo">Aplicar el saldo a favor</h2>
          <RevisionCobro modo="credito" vista={vista} accion={aplicarCredito.bind(null, familia)} cuentas={[]} hoy={hoy} clave={randomUUID()} areaId={area.id} />
        </section>
      ) : null}
      <section className="admin-card admin-block" aria-labelledby="oficina-titulo">
        <h2 id="oficina-titulo">Registrar un pago recibido</h2>
        <RevisionCobro modo="oficina" vista={vista} accion={cobrarEnOficina.bind(null, familia)} cuentas={abiertas} hoy={hoy} clave={randomUUID()} areaId={area.id} />
      </section>
    </main>
  );
}
