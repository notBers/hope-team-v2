import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../modules/academia/admin/validacion";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { archivarBicicleta } from "../../../../modules/taller/acciones";
import { listarBicicletas, listarCuentasPropias, listarRiders, listarVouchers } from "../../../../modules/taller/datos";
import { abierto, fichaBici, formatearMomento, textoEstado, tonoEstado } from "../../../../modules/taller/estados";
import { FormularioBici } from "../../../../modules/taller/formulario-bici";
import { formatMxn } from "../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Bicicleta" };

export default async function BicicletaPage({ params }: PageProps<"/portal/bicicletas/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirSesionFamiliar(`/portal/bicicletas/${id}`);
  if (!esUuid(id)) notFound();
  const cuentas = await listarCuentasPropias(supabase);
  const bici = (await listarBicicletas(supabase, cuentas.map((c) => c.id))).find((b) => b.id === id);
  if (!bici) notFound();
  const [riders, lista] = await Promise.all([listarRiders(supabase, [bici.familia_id]), listarVouchers(supabase, { grupo: "todos", familia: bici.familia_id, limite: 100 })]);
  const trabajos = lista.filas.filter((v) => v.bicicleta?.id === bici.id);
  const ocupada = trabajos.some((v) => abierto(v.estado));

  return (
    <main className="shell admin-page tll-angosto">
      <Link className="back-link" href="/portal/bicicletas">
        Mis bicis
      </Link>
      <header className="encabezado">
        <div>
          <h1>
            {bici.marca} {bici.modelo}
          </h1>
          <p className="muted">
            {fichaBici(bici)}
            {bici.serie ? ` · Serie ${bici.serie}` : ""}
          </p>
        </div>
        {!bici.archivada_en ? (
          <Link className="primary-action admin-button" href={`/portal/taller/nuevo?bici=${bici.id}`}>
            Pedir servicio
          </Link>
        ) : null}
      </header>

      <section className="tll-bloque" aria-labelledby="trabajos-titulo">
        <h2 id="trabajos-titulo">Lo que se le ha hecho</h2>
        {trabajos.length === 0 ? (
          <p className="muted">Todavía no ha pasado por el taller.</p>
        ) : (
          <ul className="document-list">
            {trabajos.map((v) => (
              <li key={v.id} className="document-card">
                <h3>
                  <Link className="enlace" href={`/portal/taller/${v.id}`}>
                    {v.titulo}
                  </Link>
                </h3>
                <p className="tll-trabajo-pie">
                  <span className="estado-tag" data-tono={tonoEstado[v.estado]}>
                    {textoEstado[v.estado]}
                  </span>
                  <span className="muted">{formatearMomento(v.entregado_en ?? v.creado_en)}</span>
                  {v.cargo_id && v.total_centavos != null ? <span className="cifra">{formatMxn(v.total_centavos)}</span> : null}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="tll-bloque" aria-labelledby="datos-titulo">
        <h2 id="datos-titulo">Datos de la bici</h2>
        {bici.archivada_en ? (
          <FormularioAccion accion={archivarBicicleta.bind(null, bici.id, false)} boton="Regresar al garaje" enviando="Guardando…" />
        ) : (
          <>
            <details>
              <summary>Editar</summary>
              <FormularioBici id={bici.id} bici={bici} cuentas={cuentas} riders={riders} />
            </details>
            <details>
              <summary>Archivar</summary>
              <FormularioAccion accion={archivarBicicleta.bind(null, bici.id, true)} boton="Archivar bici" enviando="Archivando…" variante="secundario" className="tll-peligro">
                <p className="muted">{ocupada ? "Tiene un trabajo abierto: podrás archivarla cuando se cierre." : "Sale de tu garaje, pero su historial se conserva."}</p>
              </FormularioAccion>
            </details>
          </>
        )}
      </section>
    </main>
  );
}
