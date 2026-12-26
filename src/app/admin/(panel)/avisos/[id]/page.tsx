import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listarCategorias, listarFamilias, listarGrupos } from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { archivarAviso, publicarAviso, restaurarAviso } from "../../../../../modules/comunicacion/avisos/acciones";
import { avisoAdmin, type Destinatario, destinatariosDeAviso, type EnvioDeAviso, enviosDeAviso, rutaAvisos } from "../../../../../modules/comunicacion/avisos/datos";
import { FormularioAviso, TextoAviso } from "../../../../../modules/comunicacion/avisos/formulario-aviso";
import { textoEstadoAviso } from "../../../../../modules/comunicacion/avisos/validacion";
import { textoEstadoEnvio } from "../../../../../modules/comunicacion/envios/datos";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Aviso | Administración Leones FC" };

function TablaDestinatarios({ filas, envios }: { filas: Destinatario[]; envios: EnvioDeAviso[] | null }) {
  const porFamilia = new Map(envios?.map((e) => [e.familia_id, e]));
  return (
    <table className="admin-table">
      <caption className="sr-only">Familias destinatarias</caption>
      <thead>
        <tr>
          <th scope="col">Familia</th>
          <th scope="col">Alumnos</th>
          <th scope="col">Acceso al portal</th>
          {envios ? <th scope="col">Lectura</th> : null}
          {envios ? <th scope="col">Envío simulado</th> : null}
        </tr>
      </thead>
      <tbody>
        {filas.map((d) => {
          const envio = porFamilia.get(d.familia_id);
          return (
            <tr key={d.familia_id}>
              <th scope="row">{d.familia}</th>
              <td data-etiqueta="Alumnos">{d.alumnos || "Sin alumnos vinculados"}</td>
              <td data-etiqueta="Acceso al portal">
                {d.representantes === 0 ? (
                  <span className="aviso-alerta">Sin representante con acceso</span>
                ) : d.representantes === 1 ? (
                  "1 representante"
                ) : (
                  `${d.representantes} representantes`
                )}
              </td>
              {envios ? <td data-etiqueta="Lectura">{d.visto_en ? `Visto ${formatearFecha(d.visto_en)}` : "Sin abrir"}</td> : null}
              {envios ? (
                <td data-etiqueta="Envío simulado">
                  {envio ? `${textoEstadoEnvio[envio.estado]} · ${envio.intentos} ${envio.intentos === 1 ? "intento" : "intentos"}` : "Sin envío"}
                </td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default async function AvisoAdminPage({ params }: PageProps<"/admin/avisos/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirAdministrador(`/admin/avisos/${id}`);
  const aviso = await avisoAdmin(supabase, id);
  if (!aviso) notFound();
  const publicado = aviso.estado === "publicado";
  const [destinatarios, envios, categorias, grupos, familias] = await Promise.all([
    destinatariosDeAviso(supabase, id),
    publicado ? enviosDeAviso(supabase, id) : Promise.resolve(null),
    aviso.estado === "borrador" ? listarCategorias(supabase) : Promise.resolve([]),
    aviso.estado === "borrador" ? listarGrupos(supabase) : Promise.resolve([]),
    aviso.estado === "borrador" ? listarFamilias(supabase) : Promise.resolve([]),
  ]);
  const sinAcceso = destinatarios.filter((d) => d.representantes === 0).length;
  const n = destinatarios.length;

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={rutaAvisos({ estado: aviso.estado, pagina: 1 })}>
        Volver a avisos
      </Link>
      <div className="document-heading">
        <h1>{aviso.titulo}</h1>
        <span className={`status-tag aviso-${aviso.estado}`}>{textoEstadoAviso[aviso.estado]}</span>
      </div>
      <p className="admin-lead">
        {publicado && aviso.publicado_en
          ? `Publicado ${formatearFecha(aviso.publicado_en)} para ${aviso.audiencia_nombre}. Ya no se pueden cambiar el texto ni los destinatarios.`
          : aviso.estado === "archivado"
            ? "Este borrador está archivado. Restáuralo si quieres editarlo o publicarlo."
            : "Es un borrador: las familias no lo verán hasta que lo publiques."}
      </p>

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="vista-previa">
          <h2 id="vista-previa">{publicado ? "Texto publicado" : "Vista previa"}</h2>
          <article className="aviso-previa" aria-label="Aviso como lo ve la familia">
            <h3>{aviso.titulo}</h3>
            <TextoAviso cuerpo={aviso.cuerpo} />
          </article>
        </section>

        <section className="admin-card" aria-labelledby="destinatarios">
          <h2 id="destinatarios">{publicado ? "Destinatarios guardados" : "Destinatarios"}</h2>
          <p className="admin-fact">
            {n === 0
              ? "Con los vínculos vigentes de hoy, este aviso no llega a ninguna familia."
              : `${n} ${n === 1 ? "familia" : "familias"}${publicado ? " recibieron el aviso." : " según los vínculos vigentes de hoy."}`}
            {sinAcceso > 0 ? ` ${sinAcceso} sin representante con acceso: no podrán leerlo en el portal hasta aceptar su invitación.` : ""}
          </p>
          {n > 0 ? <TablaDestinatarios filas={destinatarios} envios={envios} /> : null}
          {aviso.estado === "borrador" ? (
            <FormularioAccion
              accion={publicarAviso.bind(null, aviso.id)}
              boton={n === 1 ? "Publicar para 1 familia" : `Publicar para ${n} familias`}
              enviando="Publicando…"
              etiqueta="Publicar aviso"
              deshabilitado={n === 0}
              className="aviso-publicar"
            >
              <input type="hidden" name="version" value={aviso.version} />
              <input type="hidden" name="destinatarios" value={destinatarios.map((d) => d.familia_id).join(",")} />
              <label className="choice">
                <input type="checkbox" name="confirmar" value="si" required />
                Revisé el texto y los destinatarios
              </label>
            </FormularioAccion>
          ) : null}
          {publicado ? (
            <p className="admin-fact">
              <Link href="/admin/avisos/envios">Ver la cola de envíos</Link>
            </p>
          ) : null}
        </section>

        {aviso.estado === "borrador" ? (
          <section className="admin-card admin-card-wide" aria-labelledby="editar">
            <h2 id="editar">Editar borrador</h2>
            <FormularioAviso
              id={aviso.id}
              version={aviso.version}
              titulo={aviso.titulo}
              cuerpo={aviso.cuerpo}
              audiencia={aviso.audiencia}
              audienciaId={aviso.audiencia_id}
              categorias={categorias}
              grupos={grupos}
              familias={familias}
            />
            <FormularioAccion
              accion={archivarAviso.bind(null, aviso.id)}
              boton="Archivar borrador"
              enviando="Archivando…"
              etiqueta="Archivar borrador"
              variante="secundario"
              className="aviso-archivar"
            >
              <input type="hidden" name="version" value={aviso.version} />
            </FormularioAccion>
          </section>
        ) : null}

        {aviso.estado === "archivado" ? (
          <section className="admin-card admin-card-wide" aria-label="Restaurar borrador">
            <FormularioAccion accion={restaurarAviso.bind(null, aviso.id)} boton="Restaurar borrador" enviando="Restaurando…" etiqueta="Restaurar borrador">
              <input type="hidden" name="version" value={aviso.version} />
            </FormularioAccion>
          </section>
        ) : null}
      </div>
    </main>
  );
}
