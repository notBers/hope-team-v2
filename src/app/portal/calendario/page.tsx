import type { Metadata } from "next";
import { Calendario } from "../../../modules/actividad/calendario/agenda";
import { listarSesiones } from "../../../modules/actividad/calendario/datos";
import { filtrarSesiones, leerFiltrosCalendario, rangoVista, type Vista } from "../../../modules/actividad/calendario/vista";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Calendario" };

const vistas: readonly Vista[] = ["agenda", "mes"];

export default async function CalendarioCuentaPage({ searchParams }: PageProps<"/portal/calendario">) {
  const { supabase } = await exigirSesionFamiliar("/portal/calendario");
  const filtros = leerFiltrosCalendario(await searchParams, vistas);
  const rango = rangoVista(filtros.vista, filtros.fecha);
  const sesiones = await listarSesiones(supabase, rango.desde, rango.hasta);

  return (
    <main className="shell admin-page">
      <h1>Calendario</h1>
      <Calendario base="/portal/calendario" filtros={filtros} vistas={vistas} sesiones={filtrarSesiones(sesiones, filtros)} />
    </main>
  );
}
