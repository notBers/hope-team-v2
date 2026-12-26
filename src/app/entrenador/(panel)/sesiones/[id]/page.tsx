import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { etiquetaSesion } from "../../../../../modules/actividad/calendario/agenda";
import { diaEnQuito, horaEnQuito, lunesDe, nombreDia } from "../../../../../modules/actividad/calendario/fechas";
import { sesionVisible } from "../../../../../modules/actividad/asistencia/datos";
import { PanelSesion } from "../../../../../modules/actividad/asistencia/panel-sesion";
import { exigirEntrenador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Sesión | Leones FC" };

export default async function SesionEntrenadorPage({ params }: PageProps<"/entrenador/sesiones/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirEntrenador(`/entrenador/sesiones/${id}`);
  // RLS deja leer al responsable sus sesiones; la base confirma además que la gestiona.
  const sesion = await sesionVisible(supabase, id);
  if (!sesion) notFound();
  const { data: propia, error } = await supabase.rpc("gestiona_sesion", { p_sesion: id });
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  if (propia !== true) notFound();

  const dia = diaEnQuito(sesion.inicio);
  const cancelada = sesion.estado === "cancelada";
  return (
    <main className="shell admin-page">
      <Link className="back-link" href={`/entrenador/calendario?semana=${lunesDe(dia)}`}>
        Volver a la semana
      </Link>
      <h1>
        {etiquetaSesion(sesion)}
        {cancelada ? <span className="status-tag is-cancelada">Cancelada</span> : null}
      </h1>
      <p className="admin-lead">
        {nombreDia(dia)}, {horaEnQuito(sesion.inicio)}–{horaEnQuito(sesion.fin)} · {sesion.grupo} ({sesion.categoria}) · {sesion.cancha}
      </p>
      {cancelada ? <p className="admin-notice">Motivo de la cancelación: {sesion.motivo_cancelacion}</p> : null}
      <div className="admin-sections">
        <PanelSesion supabase={supabase} sesion={sesion} />
      </div>
    </main>
  );
}
