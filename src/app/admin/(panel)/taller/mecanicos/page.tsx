import { claveDeCorreo } from "../../../../../modules/correo/config";
import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { exigirArea } from "../../../../../modules/areas/areas";
import { archivarMecanico, guardarMecanico } from "../../../../../modules/taller/acciones";
import { listarMecanicos, listarVouchers } from "../../../../../modules/taller/datos";
import { InvitarMecanico } from "../../../../../modules/taller/invitar-mecanico";
import type { Mecanico } from "../../../../../modules/taller/tipos";

export const metadata: Metadata = { title: "Mecánicos" };

function CamposMecanico({ ficha, id }: { ficha?: Mecanico; id: string }) {
  return (
    <>
      <div className="field">
        <label htmlFor={`nombre-${id}`}>Nombre</label>
        <input id={`nombre-${id}`} name="nombre" maxLength={80} defaultValue={ficha?.nombre} autoComplete="off" />
      </div>
      <label className="tll-check">
        <input type="checkbox" name="cotiza" value="si" defaultChecked={ficha?.puede_cotizar} />
        Puede enviar presupuestos al cliente
      </label>
    </>
  );
}

export default async function MecanicosPage() {
  const { supabase, puedeGestionar } = await exigirArea("/admin/taller/mecanicos", "taller");
  const [fichas, abiertos] = await Promise.all([listarMecanicos(supabase, { archivados: true }), listarVouchers(supabase, { grupo: "activos", limite: 100 })]);
  const carga = new Map<string, number>();
  for (const v of abiertos.filas) if (v.mecanico_id) carga.set(v.mecanico_id, (carga.get(v.mecanico_id) ?? 0) + 1);
  const activos = fichas.filter((f) => !f.archivado_en);
  const archivados = fichas.filter((f) => f.archivado_en);
  const nueva = randomUUID();

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/taller">
        Taller
      </Link>
      <h1>Mecánicos</h1>

      <div className="tll-ficha">
        <div className="tll-columna">
          {activos.length === 0 ? (
            <div className="vacio">
              <h2>Sin mecánicos todavía</h2>
              <p>Crea la ficha, asígnale trabajos e invítalo para que los vea en su teléfono.</p>
            </div>
          ) : (
            <ul className="tll-mecanicos">
              {activos.map((m) => {
                const n = carga.get(m.id) ?? 0;
                return (
                  <li key={m.id}>
                    <div className="tll-mecanico-cabeza">
                      <h2>{m.nombre}</h2>
                      <Link className="enlace" href={`/admin/taller?mecanico=${m.id}`}>
                        {n} {n === 1 ? "trabajo abierto" : "trabajos abiertos"}
                      </Link>
                    </div>
                    <p className="tll-mecanico-estado">
                      <span className="estado-tag" data-tono={m.user_id ? "ok" : "alerta"}>
                        {m.user_id ? "Con acceso" : "Sin acceso"}
                      </span>
                      <span className="estado-tag" data-tono={m.puede_cotizar ? "oro" : "acero"}>
                        {m.puede_cotizar ? "Cotiza" : "Solo diagnostica"}
                      </span>
                    </p>
                    {puedeGestionar ? (
                      <>
                        {!m.user_id ? (
                          <details>
                            <summary>Invitar a la aplicación</summary>
                            <InvitarMecanico id={m.id} nombre={m.nombre} clave={claveDeCorreo(process.env)} />
                          </details>
                        ) : null}
                        <details>
                          <summary>Editar ficha</summary>
                          <FormularioAccion accion={guardarMecanico.bind(null, m.id)} boton="Guardar" enviando="Guardando…" variante="secundario">
                            <CamposMecanico ficha={m} id={m.id} />
                          </FormularioAccion>
                          <FormularioAccion accion={archivarMecanico.bind(null, m.id, true)} boton="Archivar ficha" enviando="Archivando…" variante="secundario" className="tll-peligro tll-archivar">
                            <p className="field-help">Para archivar, primero reasigna sus trabajos abiertos.</p>
                          </FormularioAccion>
                        </details>
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {archivados.length > 0 ? (
            <details>
              <summary>Archivados ({archivados.length})</summary>
              <ul className="tll-mecanicos">
                {archivados.map((m) => (
                  <li key={m.id}>
                    <div className="tll-mecanico-cabeza">
                      <h2>{m.nombre}</h2>
                    </div>
                    {puedeGestionar ? <FormularioAccion accion={archivarMecanico.bind(null, m.id, false)} boton="Restaurar" enviando="Restaurando…" variante="secundario" /> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
        {puedeGestionar ? (
          <aside className="tll-lado">
            <section aria-labelledby="nueva-ficha">
              <h2 id="nueva-ficha">Nuevo mecánico</h2>
              <FormularioAccion key={nueva} accion={guardarMecanico.bind(null, nueva)} boton="Crear ficha" enviando="Creando…" limpiarAlGuardar etiqueta="Nuevo mecánico">
                <CamposMecanico id="nuevo" />
              </FormularioAccion>
            </section>
          </aside>
        ) : null}
      </div>
    </main>
  );
}
