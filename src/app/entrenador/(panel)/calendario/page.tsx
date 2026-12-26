import type { Metadata } from "next";
import { Agenda, NavegacionSemana } from "../../../../modules/actividad/calendario/agenda";
import { listarSemana } from "../../../../modules/actividad/calendario/datos";
import { semanaPedida } from "../../../../modules/actividad/calendario/fechas";
import { exigirEntrenador } from "../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Mi calendario | Leones FC" };

export default async function CalendarioEntrenadorPage({ searchParams }: PageProps<"/entrenador/calendario">) {
  const { supabase } = await exigirEntrenador("/entrenador/calendario");
  const lunes = semanaPedida((await searchParams).semana);
  const sesiones = await listarSemana(supabase, lunes);

  return (
    <main className="shell admin-page">
      <h1>Mi calendario</h1>
      <p className="admin-lead">Abre una sesión para escribir el plan y tomar asistencia. Si hay que cambiar la fecha, la hora o la cancha, pídeselo a la administración.</p>
      <NavegacionSemana lunes={lunes} ruta="/entrenador/calendario" />
      <Agenda lunes={lunes} sesiones={sesiones} enlace={(id) => `/entrenador/sesiones/${id}`} vacio="No tienes actividades esta semana." />
    </main>
  );
}
