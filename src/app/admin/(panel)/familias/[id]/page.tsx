import { maximoTexto } from "../../../../../modules/academia/admin/validacion";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cancelarInvitacion, corregirFamilia, invitarRepresentante } from "../../../../../modules/academia/admin/acciones";
import { obtenerFamilia } from "../../../../../modules/academia/admin/familias";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { FormularioInvitar } from "../../../../../modules/academia/admin/formulario-invitar";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { etiquetaInvitacion } from "../../../../../modules/cuenta/invitacion/validacion";
import { leerRetorno } from "../../../../../modules/academia/admin/listados";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Familia | Administración Leones FC" };

export default async function FamiliaAdminPage({ params, searchParams }: PageProps<"/admin/familias/[id]">) {
  const { id } = await params;
  const { volver } = await searchParams;
  const retorno = leerRetorno(typeof volver === "string" ? volver : undefined);
  const { supabase } = await exigirAdministrador(`/admin/familias/${id}`);
  const familia = await obtenerFamilia(supabase, id);
  if (!familia) notFound();

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={retorno?.href ?? "/admin/familias"}>
        {retorno?.texto ?? "Volver a familias"}
      </Link>
      <h1>
        {familia.nombre}
        {familia.archivada ? <span className="status-tag">Archivada</span> : null}
      </h1>
      <p className="admin-lead">
        {familia.alumnos.length === 1 ? "1 alumno vinculado" : `${familia.alumnos.length} alumnos vinculados`} ·{" "}
        <Link href={`/admin/familias/${familia.id}/cuenta`}>Cuenta y cobros</Link> ·{" "}
        <Link href={`/admin/pagos?estado=validado&familia=${familia.id}`}>Pagos de la familia</Link>
      </p>

      <div className="admin-sections">
        {!familia.archivada && (
          <section className="admin-card" aria-labelledby="nombre-titulo">
            <h2 id="nombre-titulo">Nombre de la familia</h2>
            <FormularioAccion accion={corregirFamilia.bind(null, familia.id)} boton="Guardar nombre" enviando="Guardando…" etiqueta="Corregir nombre">
              <div className="field">
                <label htmlFor="familia-nombre">Nombre</label>
                <input id="familia-nombre" name="nombre" defaultValue={familia.nombre} required maxLength={maximoTexto} />
              </div>
            </FormularioAccion>
          </section>
        )}
        <section className="admin-card" aria-labelledby="representantes-titulo">
          <h2 id="representantes-titulo">Representantes</h2>
          {familia.representantes.length === 0 ? (
            <p className="admin-fact">Ningún representante tiene acceso todavía.</p>
          ) : (
            <ul className="admin-links" aria-label="Representantes">
              {familia.representantes.map((r) => (
                <li key={r.userId}>
                  <div>
                    <strong>{r.email}</strong>
                    <span className="muted">{r.vigente ? `Con acceso desde ${formatearFecha(r.desde)}` : "Sin acceso"}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="admin-card" aria-labelledby="alumnos-titulo">
          <h2 id="alumnos-titulo">Alumnos vinculados</h2>
          {familia.alumnos.length === 0 ? (
            <p className="admin-fact">Sin alumnos vinculados.</p>
          ) : (
            <ul className="admin-links" aria-label="Alumnos vinculados">
              {familia.alumnos.map((a) => (
                <li key={a.id}>
                  <Link href={`/admin/alumnos/${a.id}`}>{a.nombre}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="invitaciones-titulo">
          <h2 id="invitaciones-titulo">Invitaciones</h2>
          {familia.archivada ? (
            <p className="admin-fact">La familia está archivada. Restáurala para invitar representantes.</p>
          ) : (
            <FormularioInvitar accion={invitarRepresentante.bind(null, familia.id)} />
          )}
          {familia.invitaciones.length > 0 ? (
            <ul className="admin-links invitation-list" aria-label="Historial de invitaciones">
              {familia.invitaciones.map((i) => (
                <li key={i.id}>
                  <div>
                    <strong>{i.email}</strong>
                    <span className="muted">
                      {etiquetaInvitacion[i.estado]} ·{" "}
                      {i.estado === "usada" && i.usada_en
                        ? `aceptada el ${formatearFecha(i.usada_en)}`
                        : i.estado === "cancelada" && i.cancelada_en
                          ? `cancelada el ${formatearFecha(i.cancelada_en)}`
                          : `${i.estado === "caducada" ? "caducó" : "caduca"} el ${formatearFecha(i.caduca_en)}`}
                    </span>
                  </div>
                  {i.estado === "vigente" ? (
                    <FormularioAccion
                      accion={cancelarInvitacion.bind(null, familia.id, i.id)}
                      boton="Cancelar"
                      enviando="Cancelando…"
                      variante="secundario"
                      etiqueta={`Cancelar invitación de ${i.email}`}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </main>
  );
}
