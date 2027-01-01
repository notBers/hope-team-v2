import { claveDeCorreo } from "../../../../../modules/correo/config";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { actualizarContacto, cambiarAccesoContacto, cancelarInvitacion, corregirFamilia, invitarRepresentante } from "../../../../../modules/academia/admin/acciones";
import { listarBicicletas, listarVouchersCuenta } from "../../../../../modules/academia/admin/datos";
import { obtenerFamilia } from "../../../../../modules/academia/admin/familias";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { FormularioInvitar } from "../../../../../modules/academia/admin/formulario-invitar";
import { leerRetorno } from "../../../../../modules/academia/admin/listados";
import { maximoTexto } from "../../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { ListaBicicletas } from "../../../../../modules/academia/bicicletas";
import { exigirArea } from "../../../../../modules/areas/areas";
import { crearEnlaceContrasena } from "../../../../../modules/cuenta/enlace/acciones";
import { CrearEnlace } from "../../../../../modules/cuenta/enlace/crear-enlace";
import { etiquetaInvitacion } from "../../../../../modules/cuenta/invitacion/validacion";
import { textoEstado, type Estado } from "../../../../../modules/taller/estados";

export const metadata: Metadata = { title: "Cuenta" };

export default async function CuentaAdminPage({ params, searchParams }: PageProps<"/admin/familias/[id]">) {
  const { id } = await params;
  const { volver } = await searchParams;
  const retorno = leerRetorno(typeof volver === "string" ? volver : undefined);
  const { supabase, area, puedeGestionar } = await exigirArea(`/admin/familias/${id}`);
  const cuenta = await obtenerFamilia(supabase, id);
  if (!cuenta) notFound();
  const [bicicletas, vouchers] = await Promise.all([listarBicicletas(supabase, { familia: cuenta.id }), listarVouchersCuenta(supabase, cuenta.id)]);
  const deportiva = area.modulos.includes("academia");
  const taller = area.modulos.includes("taller");
  const editable = puedeGestionar && !cuenta.archivada;

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={retorno?.href ?? "/admin/familias"}>
        {retorno?.texto ?? "Volver a la lista"}
      </Link>
      <div className="encabezado">
        <h1>
          {cuenta.nombre}
          {cuenta.externa ? <span className="status-tag">Cliente externo</span> : null}
          {cuenta.archivada ? <span className="status-tag">Archivada</span> : null}
        </h1>
        <div className="encabezado-acciones">
          <Link className="secondary-action admin-button" href={`/admin/familias/${cuenta.id}/cuenta`}>
            Cuenta y cobros
          </Link>
          <Link className="secondary-action admin-button" href={`/admin/pagos?estado=validado&familia=${cuenta.id}`}>
            Pagos
          </Link>
        </div>
      </div>
      {editable ? (
        <details className="admin-details">
          <summary>Corregir nombre</summary>
          <FormularioAccion accion={corregirFamilia.bind(null, cuenta.id)} boton="Guardar nombre" enviando="Guardando…" etiqueta="Corregir nombre">
            <div className="field">
              <label htmlFor="cuenta-nombre">Nombre</label>
              <input id="cuenta-nombre" name="nombre" defaultValue={cuenta.nombre} required maxLength={maximoTexto} />
            </div>
          </FormularioAccion>
        </details>
      ) : null}

      <section className="seccion" id="contacto" aria-labelledby="contacto-titulo">
        <h2 id="contacto-titulo">Contacto</h2>
        {editable ? (
          <FormularioAccion accion={actualizarContacto.bind(null, cuenta.id)} boton="Guardar contacto" enviando="Guardando…" variante="secundario" etiqueta="Contacto de la cuenta">
            <div className="field-pair">
              <div className="field">
                <label htmlFor="cuenta-correo">Correo</label>
                <input id="cuenta-correo" name="correo" type="email" autoComplete="off" defaultValue={cuenta.correo ?? ""} />
              </div>
              <div className="field">
                <label htmlFor="cuenta-telefono">Teléfono</label>
                <input id="cuenta-telefono" name="telefono" type="tel" autoComplete="off" defaultValue={cuenta.telefono ?? ""} />
              </div>
            </div>
            {cuenta.alumnos.length === 0 ? (
              <label className="choice">
                <input type="checkbox" name="externa" value="si" defaultChecked={cuenta.externa} /> Cliente externo
              </label>
            ) : null}
          </FormularioAccion>
        ) : (
          <p>{[cuenta.correo, cuenta.telefono].filter(Boolean).join(" · ") || "Sin datos de contacto."}</p>
        )}
      </section>

      <section className="seccion" aria-labelledby="contactos-titulo">
        <h2 id="contactos-titulo">Quién entra a esta cuenta</h2>
        {cuenta.representantes.length === 0 ? (
          <p className="empty-note">Nadie tiene acceso a esta cuenta todavía.</p>
        ) : (
          <ul className="filas" aria-label="Contactos">
            {cuenta.representantes.map((r) => (
              <li key={r.userId} className="fila">
                <div className="fila-cuerpo">
                  <a className="enlace" href={`mailto:${r.email}`}>
                    {r.email}
                  </a>
                  <span className="muted">{r.vigente ? `Con acceso desde ${formatearFecha(r.desde)}` : "Sin acceso"}</span>
                </div>
                {editable && r.vigente ? <CrearEnlace accion={crearEnlaceContrasena.bind(null, r.userId)} boton="Cambiar contraseña" etiqueta={`Cambiar contraseña de ${r.email}`} tipo="contrasena" /> : null}
                {editable ? (
                  <FormularioAccion
                    accion={cambiarAccesoContacto.bind(null, cuenta.id, r.userId, !r.vigente)}
                    boton={r.vigente ? "Quitar acceso" : "Devolver acceso"}
                    enviando="Guardando…"
                    variante="secundario"
                    etiqueta={`${r.vigente ? "Quitar" : "Devolver"} acceso a ${r.email}`}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="seccion" aria-labelledby="alumnos-titulo">
        <h2 id="alumnos-titulo">Alumnos</h2>
        {cuenta.alumnos.length === 0 ? (
          <p className="empty-note">Sin alumnos.</p>
        ) : (
          <ul className="filas" aria-label="Alumnos de la cuenta">
            {cuenta.alumnos.map((a) => (
              <li key={a.id} className="fila">
                {deportiva ? (
                  <Link className="enlace" href={`/admin/alumnos/${a.id}`}>
                    {a.nombre}
                  </Link>
                ) : (
                  <span>{a.nombre}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="seccion" aria-labelledby="bicicletas-titulo">
        <h2 id="bicicletas-titulo">Bicicletas</h2>
        <ListaBicicletas bicicletas={bicicletas} vacio="Sin bicicletas registradas." />
      </section>

      <section className="seccion" aria-labelledby="vouchers-titulo">
        <h2 id="vouchers-titulo">Vouchers</h2>
        {vouchers.length === 0 ? (
          <p className="empty-note">Sin vouchers.</p>
        ) : (
          <ul className="filas" aria-label="Vouchers de la cuenta">
            {vouchers.map((v) => (
              <li key={v.id} className="fila">
                <div className="fila-cuerpo">
                  {taller ? (
                    <Link className="enlace" href={`/admin/taller/${v.id}`}>
                      V-{String(v.numero).padStart(6, "0")} · {v.titulo}
                    </Link>
                  ) : (
                    <strong>
                      V-{String(v.numero).padStart(6, "0")} · {v.titulo}
                    </strong>
                  )}
                  <span className="muted">{textoEstado[v.estado as Estado] ?? v.estado}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="seccion" aria-labelledby="invitaciones-titulo">
        <h2 id="invitaciones-titulo">Invitaciones</h2>
        {cuenta.archivada ? <p className="muted">La cuenta está archivada: no admite invitaciones.</p> : null}
        {editable ? <FormularioInvitar accion={invitarRepresentante.bind(null, cuenta.id)} correo={cuenta.representantes.length === 0 ? (cuenta.correo ?? undefined) : undefined} clave={claveDeCorreo(process.env)} /> : null}
        {cuenta.invitaciones.length === 0 ? (
          <p className="empty-note">Sin invitaciones.</p>
        ) : (
          <ul className="filas" aria-label="Historial de invitaciones">
            {cuenta.invitaciones.map((i) => (
              <li key={i.id} className="fila">
                <div className="fila-cuerpo">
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
                {puedeGestionar && i.estado === "vigente" ? (
                  <FormularioAccion
                    accion={cancelarInvitacion.bind(null, cuenta.id, i.id)}
                    boton="Cancelar invitación"
                    enviando="Cancelando…"
                    variante="secundario"
                    etiqueta={`Cancelar invitación de ${i.email}`}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
