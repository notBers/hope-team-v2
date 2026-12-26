import type { Metadata } from "next";
import { Agenda, NavegacionSemana } from "../../../modules/actividad/calendario/agenda";
import { listarSemana } from "../../../modules/actividad/calendario/datos";
import { semanaPedida } from "../../../modules/actividad/calendario/fechas";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Calendario" };

export default async function CalendarioFamiliaPage({ searchParams }: PageProps<"/portal/calendario">) {
  const { supabase } = await exigirSesionFamiliar("/portal/calendario");
  const lunes = semanaPedida((await searchParams).semana);
  const sesiones = await listarSemana(supabase, lunes);

  return (
    <main className="shell admin-page">
      <h1>Calendario</h1>
      <p className="admin-lead">Si el club cambia o cancela una actividad, aquí aparece marcada.</p>
      <NavegacionSemana lunes={lunes} ruta="/portal/calendario" />
      <Agenda lunes={lunes} sesiones={sesiones} vacio="No hay actividades esta semana." />
    </main>
  );
}
