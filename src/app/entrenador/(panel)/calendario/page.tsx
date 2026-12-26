import type { Metadata } from "next";
import { Calendario } from "../../../../modules/actividad/calendario/agenda";
import { listarSesiones } from "../../../../modules/actividad/calendario/datos";
import { leerFiltrosCalendario, rangoVista, type Vista } from "../../../../modules/actividad/calendario/vista";
import { exigirEntrenador } from "../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Mi calendario" };

const vistas: readonly Vista[] = ["semana"];

export default async function CalendarioEntrenadorPage({ searchParams }: PageProps<"/entrenador/calendario">) {
  const { supabase } = await exigirEntrenador("/entrenador/calendario");
  const filtros = leerFiltrosCalendario(await searchParams, vistas);
  const rango = rangoVista(filtros.vista, filtros.fecha);
  const sesiones = await listarSesiones(supabase, rango.desde, rango.hasta);

  return (
    <main className="shell admin-page">
      <h1>Mi calendario</h1>
      <Calendario base="/entrenador/calendario" filtros={filtros} vistas={vistas} sesiones={sesiones} enlace={(id) => `/entrenador/sesiones/${id}`} />
    </main>
  );
}
