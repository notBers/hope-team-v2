import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listarCategorias, listarFamilias } from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { exigirArea } from "../../../../../modules/areas/areas";
import { archivarAlbum, elegirPortada, publicarAlbum, restaurarAlbum, retirarAlbum, retirarFoto } from "../../../../../modules/galeria/acciones";
import { CargadorFotos } from "../../../../../modules/galeria/cargador-fotos";
import {
  albumAdmin,
  destinatariosAlbum,
  fotosAdmin,
  fotosRetiradas,
  historialAlbum,
  publicaciones,
  textoCambio,
  type Destinatario,
} from "../../../../../modules/galeria/datos";
import { formatearDia } from "../../../../../modules/galeria/fechas";
import { FormularioAlbum, FormularioAudiencia } from "../../../../../modules/galeria/formularios";
import { leerCantidad, textoEstadoAlbum, urlMiniatura } from "../../../../../modules/galeria/reglas";
import { maximoMotivo } from "../../../../../modules/galeria/validacion";
import { CargarMas } from "../../../../../shared/cargar-mas";
import { VolverAFila } from "../../../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Álbum" };

const porPagina = 24;

function TablaCuentas({ filas, vigentes }: { filas: Destinatario[]; vigentes: boolean }) {
  return (
    <table className="admin-table">
      <caption className="sr-only">{vigentes ? "Cuentas de la publicación vigente" : "Cuentas que verán el álbum"}</caption>
      <thead>
        <tr>
          <th scope="col">Cuenta</th>
          <th scope="col">Alumnos</th>
          <th scope="col">{vigentes ? "Acceso hoy" : "Acceso al portal"}</th>
        </tr>
      </thead>
      <tbody>
        {filas.map((d) => (
          <tr key={d.familia_id}>
            <th scope="row">{d.familia}</th>
            <td data-etiqueta="Alumnos">{d.alumnos || "Elegida sin alumnos vinculados"}</td>
            <td data-etiqueta={vigentes ? "Acceso hoy" : "Acceso al portal"}>
              {vigentes && !d.acceso_vigente ? (
                <span className="aviso-alerta">Sin acceso: cambió el vínculo o la categoría</span>
              ) : d.representantes === 0 ? (
                <span className="aviso-alerta">Sin representante con acceso</span>
              ) : d.representantes === 1 ? (
                "1 representante"
              ) : (
                `${d.representantes} representantes`
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function AlbumAdminPage({ params, searchParams }: PageProps<"/admin/galeria/[id]">) {
  const { id } = await params;
  const { supabase, puedeGestionar } = await exigirArea(`/admin/galeria/${id}`, "academia");
  const album = await albumAdmin(supabase, id);
  if (!album) notFound();
  const cantidad = leerCantidad((await searchParams).n, porPagina, 300);
  const archivado = album.archivado_en !== null;
  const publicado = album.estado === "publicado";
  const editable = puedeGestionar && !archivado;

  const [{ fotos, total, pendientes }, retiradas, previa, vigentes, historial, pubs, categorias, familias] = await Promise.all([
    fotosAdmin(supabase, album.id, cantidad),
    fotosRetiradas(supabase, album.id),
    archivado ? Promise.resolve([]) : destinatariosAlbum(supabase, album.id, false),
    publicado ? destinatariosAlbum(supabase, album.id, true) : Promise.resolve([]),
    historialAlbum(supabase, album.id),
    publicaciones(supabase, album.id),
    listarCategorias(supabase),
    listarFamilias(supabase),
  ]);
  const vigente = pubs.find((p) => p.id === album.publicacion_id) ?? null;
  const cambios = publicado && vigente !== null && vigente.album_version < album.version;
  // Cuentas que entraron o salieron de la audiencia desde la publicación.
  const clave = (filas: { familia_id: string }[]) => filas.map((d) => d.familia_id).sort().join(",");
  const audienciaCambio = publicado && clave(previa) !== clave(vigentes);
  const portada = album.portada_id;
  const n = previa.length;
  const sinAcceso = previa.filter((d) => d.representantes === 0).length;
  const ultima = fotos[fotos.length - 1];
  const siguiente = ultima && fotos.length < total ? `/admin/galeria/${album.id}?n=${cantidad + porPagina}#foto-${ultima.id}` : null;
  const puedePublicar = editable && n > 0 && total > 0 && album.audiencia !== null && (!publicado || cambios || audienciaCambio);

  const lead = archivado
    ? "Álbum archivado. Restáuralo para editarlo o publicarlo."
    : publicado && vigente
      ? `Publicado ${formatearFecha(vigente.creada_en)} para ${vigente.audiencia_nombre}.${cambios ? " Hay cambios sin publicar: las cuentas siguen viendo la versión publicada." : ""}`
      : album.estado === "retirado"
        ? "Retirado: las cuentas no lo ven. Puedes corregirlo y volver a publicarlo."
        : "Borrador: las cuentas no lo ven hasta que lo publiques.";

  return (
    <main className="shell admin-page">
      <VolverAFila />
      <Link className="back-link" href={`/admin/galeria#album-${album.id}`}>
        Volver a la galería
      </Link>
      <div className="document-heading">
        <h1>{album.titulo}</h1>
        <span className={`status-tag album-${archivado ? "archivado" : album.estado}`}>{archivado ? "Archivado" : textoEstadoAlbum[album.estado]}</span>
        {cambios ? <span className="status-tag album-cambios">Cambios sin publicar</span> : null}
      </div>
      <p className="admin-lead">{lead}</p>

      <div className="admin-sections">
        {editable ? (
          <section className="admin-card" aria-labelledby="datos">
            <h2 id="datos">Datos del álbum</h2>
            <FormularioAlbum id={album.id} version={album.version} titulo={album.titulo} fecha={album.fecha_evento} descripcion={album.descripcion} />
          </section>
        ) : null}
        {editable ? (
          <section className="admin-card" aria-labelledby="audiencia">
            <h2 id="audiencia">Audiencia</h2>
            <FormularioAudiencia
              albumId={album.id}
              version={album.version}
              audiencia={album.audiencia}
              categoriaId={album.audiencia_categoria_id}
              familiasElegidas={album.familias}
              categorias={categorias}
              familias={familias}
            />
          </section>
        ) : null}

        <section className="admin-card admin-card-wide" aria-labelledby="fotos">
          <h2 id="fotos">Fotos</h2>
          <p className="admin-fact">
            {total === 0 ? "Todavía no hay fotos." : `${total} ${total === 1 ? "foto" : "fotos"}`}
            {publicado && pendientes > 0 ? ` · ${pendientes} ${pendientes === 1 ? "pendiente" : "pendientes"} de publicar` : ""}
          </p>
          {editable ? <CargadorFotos albumId={album.id} /> : null}
          {fotos.length > 0 ? (
            <ul className="galeria-cuadricula galeria-cuadricula-admin" aria-label="Fotos del álbum">
              {fotos.map((f, i) => (
                <li key={f.id} id={`foto-${f.id}`} className="galeria-foto-admin">
                  <a href={`/galeria/foto/${f.id}`} target="_blank" rel="noreferrer" className="galeria-miniatura">
                    {/* eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el permiso */}
                    <img src={urlMiniatura(f.id)} alt={`Foto ${i + 1}${f.nombre_original ? `: ${f.nombre_original}` : ""}`} width={240} height={240} loading="lazy" />
                  </a>
                  <p className="galeria-etiquetas">
                    {f.id === portada ? <span className="status-tag album-publicado">Portada</span> : null}
                    {publicado && !f.publicada ? <span className="status-tag album-cambios">Sin publicar</span> : null}
                  </p>
                  {editable ? (
                    <div className="galeria-foto-acciones">
                      {f.id !== portada ? (
                        <FormularioAccion
                          accion={elegirPortada.bind(null, album.id, f.id)}
                          boton="Usar de portada"
                          enviando="Guardando…"
                          etiqueta={`Usar la foto ${i + 1} de portada`}
                          variante="secundario"
                        />
                      ) : null}
                      <details className="galeria-retirar">
                        <summary>Retirar</summary>
                        <FormularioAccion accion={retirarFoto.bind(null, album.id, f.id)} boton="Retirar foto" enviando="Retirando…" etiqueta={`Retirar la foto ${i + 1}`}>
                          <div className="field">
                            <label htmlFor={`motivo-${f.id}`}>Motivo</label>
                            <input id={`motivo-${f.id}`} name="motivo" required maxLength={maximoMotivo} autoComplete="off" />
                          </div>
                          <p className="field-help">Deja de verse en el momento y se elimina del almacenamiento. No se puede deshacer.</p>
                        </FormularioAccion>
                      </details>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <CargarMas mostradas={fotos.length} total={total} href={siguiente} tope={false} que={total === 1 ? "foto" : "fotos"} />
        </section>

        {editable ? (
          <section className="admin-card admin-card-wide" aria-labelledby="vista-previa">
            <h2 id="vista-previa">Vista previa y publicación</h2>
            <article className="galeria-previa" aria-label="Álbum como lo verá la cuenta">
              {portada ? (
                // eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el permiso
                <img className="galeria-portada" src={urlMiniatura(portada)} alt="" width={120} height={120} />
              ) : (
                <span className="galeria-portada galeria-sin-portada" aria-hidden="true" />
              )}
              <div>
                <h3>{album.titulo}</h3>
                <p className="admin-fact">
                  {formatearDia(album.fecha_evento)} · {total === 1 ? "1 foto" : `${total} fotos`}
                </p>
                {album.descripcion ? <p className="galeria-descripcion">{album.descripcion}</p> : null}
              </div>
            </article>
            <p className="admin-fact">
              {album.audiencia === null
                ? "Elige la audiencia para ver qué cuentas recibirán el álbum."
                : n === 0
                  ? "Con los vínculos vigentes de hoy, el álbum no llega a ninguna cuenta."
                  : `${n === 1 ? "1 cuenta lo verá" : `${n} cuentas lo verán`} según los vínculos vigentes de hoy.`}
              {sinAcceso > 0 ? ` ${sinAcceso} sin representante con acceso: no podrán verlo hasta aceptar su invitación.` : ""}
            </p>
            {audienciaCambio ? (
              <p className="aviso-alerta">Las cuentas de hoy no son las de la publicación vigente. Vuelve a publicar para actualizar la audiencia.</p>
            ) : null}
            {n > 0 ? <TablaCuentas filas={previa} vigentes={false} /> : null}
            {puedePublicar ? (
              <FormularioAccion
                accion={publicarAlbum.bind(null, album.id)}
                boton={publicado ? "Publicar cambios" : n === 1 ? "Publicar para 1 cuenta" : `Publicar para ${n} cuentas`}
                enviando="Publicando…"
                etiqueta="Publicar álbum"
                className="galeria-publicar"
              >
                <input type="hidden" name="version" value={album.version} />
                <input type="hidden" name="destinatarios" value={previa.map((d) => d.familia_id).join(",")} />
                <label className="choice">
                  <input type="checkbox" name="revisado" value="si" required />
                  Revisé las fotos, la portada y las cuentas
                </label>
                <label className="choice">
                  <input type="checkbox" name="autorizacion" value="si" required />
                  Las personas que aparecen cuentan con la autorización de uso de imagen del equipo
                </label>
              </FormularioAccion>
            ) : total === 0 ? (
              <p className="admin-fact">Añade al menos una foto para publicar.</p>
            ) : publicado ? (
              <p className="admin-fact">No hay cambios por publicar.</p>
            ) : null}
          </section>
        ) : null}

        {publicado ? (
          <section className="admin-card admin-card-wide" aria-labelledby="acceso">
            <h2 id="acceso">Cuentas con la publicación vigente</h2>
            <p className="admin-fact">
              Si una cuenta se suma a la categoría después de publicar, verá el álbum cuando lo vuelvas a publicar. Si un alumno se da de baja o cambia de categoría, su cuenta deja de verlo en el momento.
            </p>
            <TablaCuentas filas={vigentes} vigentes />
            {puedeGestionar ? (
            <details className="galeria-retirar">
              <summary>Retirar álbum</summary>
              <FormularioAccion accion={retirarAlbum.bind(null, album.id)} boton="Retirar álbum" enviando="Retirando…" etiqueta="Retirar álbum">
                <div className="field">
                  <label htmlFor="motivo-album">Motivo</label>
                  <input id="motivo-album" name="motivo" required maxLength={maximoMotivo} autoComplete="off" />
                </div>
                <p className="field-help">Las cuentas dejan de verlo en el momento. Las fotos se conservan para volver a publicarlo.</p>
              </FormularioAccion>
            </details>
            ) : null}
          </section>
        ) : null}

        <section className="admin-card" aria-labelledby="historial">
          <h2 id="historial">Historial</h2>
          <ol className="admin-history" aria-label="Historial del álbum">
            {historial.map((c) => (
              <li key={c.id}>
                {textoCambio(c)}
                <span>{formatearFecha(c.creado_en)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="admin-card" aria-labelledby="estado-album">
          <h2 id="estado-album">{archivado ? "Restaurar" : "Archivo"}</h2>
          {retiradas.length > 0 ? (
            <>
              <h3>Fotos retiradas</h3>
              <ol className="admin-history" aria-label="Fotos retiradas">
                {retiradas.map((r) => (
                  <li key={r.id}>
                    {r.nombre_original ?? "Foto"}. Motivo: {r.motivo}
                    <span>{formatearFecha(r.retirada_en)}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : null}
          {!puedeGestionar ? null : archivado ? (
            <FormularioAccion accion={restaurarAlbum.bind(null, album.id)} boton="Restaurar álbum" enviando="Restaurando…" etiqueta="Restaurar álbum" />
          ) : publicado ? (
            <p className="admin-fact">Para archivar el álbum, retíralo primero.</p>
          ) : (
            <>
              <p className="admin-fact">Archivar lo saca de la lista activa. No borra fotos ni historial.</p>
              <FormularioAccion accion={archivarAlbum.bind(null, album.id)} boton="Archivar álbum" enviando="Archivando…" etiqueta="Archivar álbum" variante="secundario" />
            </>
          )}
        </section>
      </div>
    </main>
  );
}
