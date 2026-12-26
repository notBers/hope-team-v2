import type { Metadata } from "next";
import Link from "next/link";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { albumesFamilia } from "../../../modules/galeria/datos";
import { formatearDia } from "../../../modules/galeria/fechas";
import { albumesPorPagina, leerCantidad, urlMiniatura } from "../../../modules/galeria/reglas";
import { CargarMas } from "../../../shared/cargar-mas";
import { VolverAFila } from "../../../shared/volver-a-fila";

export const metadata: Metadata = { title: "Galería | Leones FC" };

export default async function GaleriaFamiliaPage({ searchParams }: PageProps<"/familia/galeria">) {
  const { supabase } = await exigirSesionFamiliar("/familia/galeria");
  const cantidad = leerCantidad((await searchParams).n, albumesPorPagina, 480);
  const albumes = await albumesFamilia(supabase, cantidad);
  const total = Number(albumes[0]?.total ?? 0);
  const ultimo = albumes[albumes.length - 1];
  const siguiente = ultimo && albumes.length < total && cantidad < 480 ? `/familia/galeria?n=${cantidad + albumesPorPagina}#album-${ultimo.id}` : null;

  return (
    <main className="shell admin-page">
      <VolverAFila />
      <h1>Galería</h1>
      <p className="admin-lead">Fotos de las actividades de tus hijos que el club compartió con tu familia.</p>
      {albumes.length === 0 ? (
        <p className="empty-note">Todavía no hay álbumes para tu familia.</p>
      ) : (
        <ul className="galeria-albumes-familia" aria-label="Álbumes">
          {albumes.map((a) => (
            <li key={a.id} id={`album-${a.id}`} className="galeria-tarjeta">
              <Link href={`/familia/galeria/${a.id}`} className="galeria-tarjeta-enlace">
                {a.portada_id ? (
                  // eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el permiso
                  <img className="galeria-tarjeta-portada" src={urlMiniatura(a.portada_id)} alt="" width={480} height={480} loading="lazy" />
                ) : null}
                <span className="galeria-tarjeta-texto">
                  <strong>{a.titulo}</strong>
                  <span>
                    {formatearDia(a.fecha_evento)} · {a.fotos === 1 ? "1 foto" : `${a.fotos} fotos`}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <CargarMas mostradas={albumes.length} total={total} href={siguiente} tope={false} que={total === 1 ? "álbum" : "álbumes"} />
    </main>
  );
}
