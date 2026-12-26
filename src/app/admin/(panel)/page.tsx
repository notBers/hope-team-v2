import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { exigirArea, obtenerAreas } from "../../../modules/areas/areas";
import { exigirAdministrador } from "../../../modules/cuenta/sesion";
import { diaCorto, diaDe, horaMx, hoyMexico, leerTablero, sumarDias, type TableroComercial, type TableroEquipo } from "../../../modules/tablero/datos";
import { TableroDeComercio, TableroDelEquipo } from "../../../modules/tablero/tablero-admin";

export const metadata: Metadata = { title: "Resumen" };

type Sesion = { id: string; tipo: string; titulo: string | null; inicio: string; estado: string; categorias: string[]; ubicacion: string | null; punto_encuentro: string | null };

export default async function ResumenPage() {
  const { supabase } = await exigirAdministrador("/admin");
  // La administración general sin áreas no tiene resumen financiero: empieza por el personal.
  if ((await obtenerAreas(supabase)).length === 0) redirect("/admin/general");
  const { area } = await exigirArea("/admin");
  const hoy = hoyMexico();

  if (!area.modulos.includes("academia")) {
    const d = await leerTablero<TableroComercial>(supabase, "tablero_comercial");
    return (
      <main className="shell admin-page">
        <header className="encabezado">
          <h1>Tienda y taller</h1>
          <div className="encabezado-acciones">
            <Link className="secondary-action admin-button" href="/admin/tienda/pedidos">
              Pedidos
            </Link>
            <Link className="primary-action admin-button" href="/admin/taller/nuevo">
              Recibir bici
            </Link>
          </div>
        </header>
        <TableroDeComercio d={d} />
      </main>
    );
  }

  const [d, semana] = await Promise.all([
    leerTablero<TableroEquipo>(supabase, "tablero_equipo"),
    supabase.rpc("calendario_visible", { p_desde: hoy, p_hasta: sumarDias(hoy, 13) }),
  ]);
  const sesiones = ((semana.data ?? []) as Sesion[]).slice(0, 6);
  return (
    <main className="shell admin-page">
      <header className="encabezado">
        <h1>Equipo</h1>
        <div className="encabezado-acciones">
          <Link className="secondary-action admin-button" href="/admin/calendario/nueva">
            Programar actividad
          </Link>
          <Link className="primary-action admin-button" href="/admin/alumnos/nuevo">
            Alta de alumno
          </Link>
        </div>
      </header>
      <TableroDelEquipo d={d}>
        <section aria-labelledby="t-agenda">
          <div className="bloque-titulo">
            <h2 id="t-agenda">Lo que viene</h2>
            <Link className="enlace" href="/admin/calendario">
              Calendario
            </Link>
          </div>
          {sesiones.length === 0 ? (
            <p className="empty-note">Sin actividades en dos semanas.</p>
          ) : (
            <ul className="filas">
              {sesiones.map((s) => (
                <li key={s.id}>
                  <Link href={`/admin/calendario/sesiones/${s.id}`}>
                    <span>
                      {s.titulo ?? "Entrenamiento"}
                      <small>{s.categorias.length ? s.categorias.join(", ") : "Todo el equipo"}</small>
                    </span>
                    <span className="tenue">{s.punto_encuentro ?? s.ubicacion}</span>
                    <span className="cifra">{s.estado === "cancelada" ? "Cancelada" : `${diaCorto(diaDe(s.inicio))} ${horaMx(s.inicio)}`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </TableroDelEquipo>
    </main>
  );
}
