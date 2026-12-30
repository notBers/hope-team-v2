import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listarCategorias, listarFamilias } from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { archivarAviso, publicarAviso, restaurarAviso } from "../../../../../modules/comunicacion/avisos/acciones";
import { avisoAdmin, type Destinatario, destinatariosDeAviso, type EnvioDeAviso, enviosDeAviso, rutaAvisos } from "../../../../../modules/comunicacion/avisos/datos";
import { FormularioAviso, TextoAviso } from "../../../../../modules/comunicacion/avisos/formulario-aviso";
import { textoEstadoAviso } from "../../../../../modules/comunicacion/avisos/validacion";
import { textoEstadoEnvio } from "../../../../../modules/comunicacion/envios/datos";
import { whatsappActivo } from "../../../../../modules/whatsapp/activo";
import { exigirArea } from "../../../../../modules/areas/areas";

export const metadata: Metadata = { title: "Aviso" };

function TablaDestinatarios({ filas, envios }: { filas: Destinatario[]; envios: EnvioDeAviso[] | null }) {
  const porFamilia = new Map(envios?.map((e) => [e.familia_id, e]));
  return (
    <table className="admin-table">
      <caption className="sr-only">Cuentas destinatarias</caption>
      <thead>
        <tr>
          <th scope="col">Cuenta</th>
          <th scope="col">Alumnos</th>
          <th scope="col">Acceso al portal</th>
          {envios ? <th scope="col">Lectura</th> : null}
          {envios && whatsappActivo() ? <th scope="col">Envío simulado</th> : null}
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
              {envios && whatsappActivo() ? (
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
  const { supabase, puedeGestionar } = await exigirArea(`/admin/avisos/${id}`, "academia");
  const aviso = await avisoAdmin(supabase, id);
  if (!aviso) notFound();
  const publicado = aviso.estado === "publicado";
  const editable = puedeGestionar && aviso.estado === "borrador";
  const [destinatarios, envios, categorias, familias] = await Promise.all([
    destinatariosDeAviso(supabase, id),
    publicado ? enviosDeAviso(supabase, id) : Promise.resolve(null),
    aviso.estado === "borrador" ? listarCategorias(supabase) : Promise.resolve([]),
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
            : "Es un borrador: las cuentas no lo verán hasta que lo publiques."}
      </p>

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="vista-previa">
          <h2 id="vista-previa">{publicado ? "Texto publicado" : "Vista previa"}</h2>
          <article className="aviso-previa" aria-label="Aviso como lo ve la cuenta">
            <h3>{aviso.titulo}</h3>
            <TextoAviso cuerpo={aviso.cuerpo} />
          </article>
        </section>

        <section className="admin-card" aria-labelledby="destinatarios">
          <h2 id="destinatarios">{publicado ? "Destinatarios guardados" : "Destinatarios"}</h2>
          <p className="admin-fact">
            {n === 0
              ? "Este aviso no llega a ninguna cuenta."
              : `${n} ${n === 1 ? "cuenta" : "cuentas"}${publicado ? " recibieron el aviso." : " lo recibirán."}`}
            {sinAcceso > 0 ? ` ${sinAcceso} todavía sin acceso al portal.` : ""}
          </p>
          {n > 0 ? <TablaDestinatarios filas={destinatarios} envios={envios} /> : null}
          {editable ? (
            <FormularioAccion
              accion={publicarAviso.bind(null, aviso.id)}
              boton={n === 1 ? "Publicar para 1 cuenta" : `Publicar para ${n} cuentas`}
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
          {publicado && whatsappActivo() ? (
            <p className="admin-fact">
              <Link href="/admin/avisos/envios">Ver la cola de envíos</Link>
            </p>
          ) : null}
        </section>

        {editable ? (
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

        {puedeGestionar && aviso.estado === "archivado" ? (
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
