import { claveDeCorreo } from "../../../../modules/correo/config";
import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import {
  archivarCategoria,
  archivarEntrenador,
  archivarUbicacion,
  asignarCategorias,
  crearEntrenador,
  crearUbicacion,
  guardarCategoria,
  invitarEntrenador,
} from "../../../../modules/academia/admin/acciones";
import { contarPorCategoria, listarCategorias, type Categoria } from "../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { FormularioInvitar } from "../../../../modules/academia/admin/formulario-invitar";
import { maximoTexto } from "../../../../modules/academia/admin/validacion";
import { listarEntrenadores, listarUbicaciones } from "../../../../modules/actividad/calendario/datos";
import { exigirArea } from "../../../../modules/areas/areas";

export const metadata: Metadata = { title: "Categorías y staff" };

function CamposCategoria({ categoria, orden }: { categoria?: Categoria; orden: number }) {
  const sufijo = categoria?.id ?? "nueva";
  return (
    <>
      {categoria ? <input type="hidden" name="id" value={categoria.id} /> : null}
      <div className="field-pair">
        <div className="field">
          <label htmlFor={`categoria-nombre-${sufijo}`}>Nombre</label>
          <input id={`categoria-nombre-${sufijo}`} name="nombre" defaultValue={categoria?.nombre} required maxLength={maximoTexto} />
        </div>
        <div className="field">
          <label htmlFor={`categoria-orden-${sufijo}`}>Orden</label>
          <input id={`categoria-orden-${sufijo}`} name="orden" type="number" min={0} max={999} defaultValue={categoria?.orden ?? orden} />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`categoria-descripcion-${sufijo}`}>Descripción</label>
        <textarea id={`categoria-descripcion-${sufijo}`} name="descripcion" rows={2} maxLength={300} defaultValue={categoria?.descripcion ?? ""} />
      </div>
    </>
  );
}

export default async function OrganizacionPage() {
  const { supabase, puedeGestionar } = await exigirArea("/admin/organizacion", "academia");
  const [categorias, entrenadores, ubicaciones] = await Promise.all([listarCategorias(supabase), listarEntrenadores(supabase), listarUbicaciones(supabase)]);
  const conteos = await contarPorCategoria(supabase, categorias);
  const activas = categorias.filter((c) => c.archivado_en === null);
  const nombreCategoria = new Map(categorias.map((c) => [c.id, c.nombre]));

  return (
    <main className="shell admin-page">
      <div className="encabezado">
        <h1>Categorías y staff</h1>
      </div>

      <section className="seccion" aria-labelledby="categorias-titulo">
        <h2 id="categorias-titulo">Categorías</h2>
        {categorias.length === 0 ? (
          <p className="empty-note">Crea la primera categoría para poder dar de alta alumnos.</p>
        ) : (
          <ul className="filas" aria-label="Categorías">
            {categorias.map((c) => {
              const archivada = c.archivado_en !== null;
              const total = conteos.get(c.id) ?? 0;
              return (
                <li key={c.id} className={archivada ? "fila is-archived" : "fila"}>
                  <div className="fila-cuerpo">
                    <strong>
                      {c.nombre}
                      {archivada ? <span className="status-tag">Archivada</span> : null}
                    </strong>
                    <span className="muted">{[`Orden ${c.orden}`, c.descripcion].filter(Boolean).join(" · ")}</span>
                  </div>
                  <Link className="enlace" href={`/admin/alumnos?categoria=${c.id}`}>
                    {total} {total === 1 ? "alumno activo" : "alumnos activos"}
                  </Link>
                  {puedeGestionar ? (
                    <details className="admin-details">
                      <summary>Editar</summary>
                      {!archivada ? (
                        <FormularioAccion accion={guardarCategoria} boton="Guardar categoría" enviando="Guardando…" etiqueta={`Editar ${c.nombre}`}>
                          <CamposCategoria categoria={c} orden={c.orden} />
                        </FormularioAccion>
                      ) : null}
                      <FormularioAccion
                        accion={archivarCategoria.bind(null, c.id, !archivada)}
                        boton={archivada ? "Restaurar" : "Archivar"}
                        enviando="Guardando…"
                        variante="secundario"
                        etiqueta={`${archivada ? "Restaurar" : "Archivar"} ${c.nombre}`}
                      />
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {puedeGestionar ? (
          <details className="admin-details">
            <summary>Nueva categoría</summary>
            <FormularioAccion accion={guardarCategoria} boton="Crear categoría" enviando="Creando…" etiqueta="Nueva categoría" limpiarAlGuardar>
              <CamposCategoria orden={categorias.length + 1} />
            </FormularioAccion>
          </details>
        ) : null}
      </section>

      <section className="seccion" aria-labelledby="entrenadores-titulo">
        <h2 id="entrenadores-titulo">Entrenadores</h2>
        {entrenadores.length === 0 ? (
          <p className="empty-note">Agrega a los entrenadores para asignarles categorías y sesiones.</p>
        ) : (
          <ul className="filas" aria-label="Entrenadores">
            {entrenadores.map((e) => {
              const archivado = e.archivado_en !== null;
              return (
                <li key={e.id} className={archivado ? "fila is-archived" : "fila"}>
                  <div className="fila-cuerpo">
                    <strong>
                      {e.nombre}
                      {archivado ? <span className="status-tag">Archivado</span> : null}
                    </strong>
                    <span className="muted">{e.categorias.map((id) => nombreCategoria.get(id)).filter(Boolean).join(", ") || "Sin categorías"}</span>
                  </div>
                  <span className="estado-tag" data-tono={e.con_acceso ? "ok" : "acero"}>
                    {e.con_acceso ? "Con acceso" : "Sin acceso"}
                  </span>
                  {puedeGestionar ? (
                    <details className="admin-details">
                      <summary>Gestionar</summary>
                      {!archivado ? (
                        <>
                          <FormularioAccion
                            accion={asignarCategorias.bind(null, e.id)}
                            boton="Guardar categorías"
                            enviando="Guardando…"
                            etiqueta={`Categorías de ${e.nombre}`}
                          >
                            <fieldset>
                              <legend>Categorías</legend>
                              <div className="choice-row">
                                {activas.map((c) => (
                                  <label key={c.id} className="choice">
                                    <input type="checkbox" name="categorias" value={c.id} defaultChecked={e.categorias.includes(c.id)} /> {c.nombre}
                                  </label>
                                ))}
                              </div>
                            </fieldset>
                          </FormularioAccion>
                          {!e.con_acceso ? (
                            <FormularioInvitar accion={invitarEntrenador.bind(null, e.id, e.nombre)} etiqueta="Correo para invitarlo" id={`entrenador-${e.id}`} clave={claveDeCorreo(process.env)} />
                          ) : null}
                        </>
                      ) : null}
                      <FormularioAccion
                        accion={archivarEntrenador.bind(null, e.id, !archivado)}
                        boton={archivado ? "Restaurar" : "Archivar"}
                        enviando="Guardando…"
                        variante="secundario"
                        etiqueta={`${archivado ? "Restaurar" : "Archivar"} a ${e.nombre}`}
                      />
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {puedeGestionar ? (
          <details className="admin-details">
            <summary>Nuevo entrenador</summary>
            <FormularioAccion accion={crearEntrenador} boton="Agregar entrenador" enviando="Agregando…" etiqueta="Nuevo entrenador" limpiarAlGuardar>
              <input type="hidden" name="id" value={randomUUID()} />
              <div className="field">
                <label htmlFor="entrenador-nombre">Nombre</label>
                <input id="entrenador-nombre" name="nombre" required maxLength={maximoTexto} />
              </div>
            </FormularioAccion>
          </details>
        ) : null}
      </section>

      <section className="seccion" aria-labelledby="ubicaciones-titulo">
        <h2 id="ubicaciones-titulo">Ubicaciones</h2>
        {ubicaciones.length === 0 ? (
          <p className="empty-note">Agrega los lugares donde entrena el equipo, con su enlace de mapa.</p>
        ) : (
          <ul className="filas" aria-label="Ubicaciones">
            {ubicaciones.map((u) => {
              const archivada = u.archivado_en !== null;
              return (
                <li key={u.id} className={archivada ? "fila is-archived" : "fila"}>
                  <div className="fila-cuerpo">
                    <strong>
                      {u.nombre}
                      {archivada ? <span className="status-tag">Archivada</span> : null}
                    </strong>
                    {u.enlace ? (
                      <a className="enlace" href={u.enlace} target="_blank" rel="noopener noreferrer">
                        Ver mapa
                      </a>
                    ) : (
                      <span className="muted">Sin enlace de mapa</span>
                    )}
                  </div>
                  {puedeGestionar ? (
                    <FormularioAccion
                      accion={archivarUbicacion.bind(null, u.id, !archivada)}
                      boton={archivada ? "Restaurar" : "Archivar"}
                      enviando="Guardando…"
                      variante="secundario"
                      etiqueta={`${archivada ? "Restaurar" : "Archivar"} ${u.nombre}`}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {puedeGestionar ? (
          <details className="admin-details">
            <summary>Nueva ubicación</summary>
            <FormularioAccion accion={crearUbicacion} boton="Agregar ubicación" enviando="Agregando…" etiqueta="Nueva ubicación" limpiarAlGuardar>
              <input type="hidden" name="id" value={randomUUID()} />
              <div className="field">
                <label htmlFor="ubicacion-nombre">Nombre</label>
                <input id="ubicacion-nombre" name="nombre" required maxLength={maximoTexto} />
              </div>
              <div className="field">
                <label htmlFor="ubicacion-enlace">Enlace de mapa</label>
                <input id="ubicacion-enlace" name="enlace" type="url" placeholder="https://maps.app.goo.gl/…" />
              </div>
            </FormularioAccion>
          </details>
        ) : null}
      </section>
    </main>
  );
}
