import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EstadoSesion, LugarSesion } from "../../../../../modules/actividad/calendario/agenda";
import { etiquetaSesion } from "../../../../../modules/actividad/calendario/aviso";
import { PanelCronograma } from "../../../../../modules/actividad/calendario/cronograma";
import { obtenerCronograma, obtenerSesion } from "../../../../../modules/actividad/calendario/datos";
import { diaEnMexico, nombreDia, rangoHoras } from "../../../../../modules/actividad/calendario/fechas";
import { exigirEntrenador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Sesión" };

export default async function SesionEntrenadorPage({ params }: PageProps<"/entrenador/sesiones/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirEntrenador(`/entrenador/sesiones/${id}`);
  const sesion = await obtenerSesion(supabase, id);
  if (!sesion) notFound();
  const { data: propia, error } = await supabase.rpc("gestiona_sesion", { p_sesion: id });
  if (error) throw new Error(`No se pudo comprobar el permiso: ${error.message}`);
  const cronograma = propia === true ? await obtenerCronograma(supabase, id) : null;

  const dia = diaEnMexico(sesion.inicio);
  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href={`/entrenador/calendario?fecha=${dia}`}>
        Volver a la semana
      </Link>
      <h1>{etiquetaSesion(sesion)}</h1>
      <p className="admin-lead">
        {nombreDia(dia)}, {rangoHoras(sesion.inicio, sesion.fin)} · {sesion.categorias.join(", ") || "Todo el equipo"}
      </p>
      <EstadoSesion sesion={sesion} />
      <LugarSesion sesion={sesion} />
      {sesion.descripcion ? <p className="texto-libre">{sesion.descripcion}</p> : null}
      {sesion.estado === "cancelada" ? <p className="aviso-alerta">Motivo de la cancelación: {sesion.motivo_cancelacion}</p> : null}
      {propia === true ? (
        <PanelCronograma key={cronograma?.version ?? 0} sesionId={sesion.id} cronograma={cronograma} editable={sesion.estado !== "cancelada"} />
      ) : null}
    </main>
  );
}
