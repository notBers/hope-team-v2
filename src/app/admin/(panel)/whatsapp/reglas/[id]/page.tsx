import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../../modules/academia/admin/formulario-accion";
import { formatearFecha } from "../../../../../../modules/academia/admin/vigencia";
import { exigirAdministrador } from "../../../../../../modules/cuenta/sesion";
import { duplicarRegla, estadoRegla, guardarRegla, restaurarVersion, simularDefinicion } from "../../../../../../modules/whatsapp/acciones";
import { leerRegla, listarPlantillas, opcionesAudiencia, plantillasVigentes } from "../../../../../../modules/whatsapp/datos";
import { describirDisparador } from "../../../../../../modules/whatsapp/definicion";
import { textoProposito } from "../../../../../../modules/whatsapp/tipos";
import { EditorRegla } from "../../../../../../modules/whatsapp/ui/editor-regla";

export const metadata: Metadata = { title: "Regla de WhatsApp | Administración Leones FC" };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const textoEstado = { borrador: "Borrador", activa: "Activa", pausada: "En pausa", archivada: "Archivada" } as Record<string, string>;

export default async function ReglaPage({ params }: PageProps<"/admin/whatsapp/reglas/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirAdministrador(`/admin/whatsapp/reglas/${id}`);
  if (!uuid.test(id)) notFound();
  const [leida, plantillas, opciones] = await Promise.all([leerRegla(supabase, id), listarPlantillas(supabase), opcionesAudiencia(supabase)]);
  if (!leida) notFound();
  const { regla, versiones } = leida;
  const actual = versiones.find((v) => v.version === regla.version_actual)!;
  const v = regla.version_actual;
  const editable = regla.estado !== "archivada";

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/whatsapp/reglas">
        Volver a reglas
      </Link>
      <h1>{regla.nombre}</h1>
      <p className="admin-lead">
        {textoProposito[regla.proposito]} · <span className={`status-tag wa-regla-${regla.estado}`}>{textoEstado[regla.estado]}</span> · versión {v}
      </p>

      <div className="wa-toolbar">
        {regla.estado === "borrador" ? <FormularioAccion accion={estadoRegla.bind(null, id, v, "activar")} boton="Activar" enviando="Activando…" etiqueta="Activar regla" /> : null}
        {regla.estado === "activa" ? <FormularioAccion accion={estadoRegla.bind(null, id, v, "pausar")} boton="Pausar" enviando="Pausando…" etiqueta="Pausar regla" variante="secundario" /> : null}
        {regla.estado === "pausada" ? <FormularioAccion accion={estadoRegla.bind(null, id, v, "reanudar")} boton="Reanudar" enviando="Reanudando…" etiqueta="Reanudar regla" /> : null}
        {regla.estado !== "archivada" ? (
          <FormularioAccion accion={estadoRegla.bind(null, id, v, "archivar")} boton="Archivar" enviando="Archivando…" etiqueta="Archivar regla" variante="secundario" />
        ) : (
          <FormularioAccion accion={estadoRegla.bind(null, id, v, "restaurar")} boton="Restaurar como borrador" enviando="Restaurando…" etiqueta="Restaurar regla" />
        )}
        <FormularioAccion accion={duplicarRegla.bind(null, id)} boton="Duplicar" enviando="Duplicando…" etiqueta="Duplicar regla" variante="secundario" />
      </div>

      <EditorRegla
        key={v}
        id={id}
        version={v}
        nombre={regla.nombre}
        proposito={regla.proposito}
        definicion={actual.definicion}
        plantillas={plantillasVigentes(plantillas)}
        opciones={opciones}
        editable={editable}
        guardar={guardarRegla.bind(null, id)}
        simular={simularDefinicion.bind(null, id)}
      />

      <section className="admin-block" aria-labelledby="versiones">
        <h2 id="versiones">Versiones</h2>
        <ol className="document-list wa-versiones">
          {versiones.map((x) => (
            <li key={x.version} className="admin-card document-card">
              <div className="document-heading">
                <h3>
                  Versión {x.version}
                  {x.version === v ? " (actual)" : ""}
                </h3>
                <span>{formatearFecha(x.creado_en)}</span>
              </div>
              <p className="document-file">
                <span>
                  {x.nombre} · {describirDisparador(x.definicion.disparador)} · plantilla {x.definicion.plantilla}
                </span>
                {x.nota ? <span>{x.nota}</span> : null}
              </p>
              {x.version !== v && editable ? (
                <FormularioAccion accion={restaurarVersion.bind(null, id, v, x.version)} boton={`Restaurar versión ${x.version}`} enviando="Restaurando…" etiqueta={`Restaurar versión ${x.version}`} variante="secundario" />
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
