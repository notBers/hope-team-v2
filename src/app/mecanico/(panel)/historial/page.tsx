import type { Metadata } from "next";
import { exigirMecanico } from "../../../../modules/cuenta/sesion";
import { listarVouchers } from "../../../../modules/taller/datos";
import { FilaMecanico } from "../../../../modules/taller/fila-movil";
import { hoyEnMexicoIso } from "../../../../modules/finanzas/planes/vigencia";
import { Paginacion } from "../../../../shared/listado";
import { leerPagina, TAMANO_PAGINA, valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Historial" };

export default async function HistorialPage({ searchParams }: PageProps<"/mecanico/historial">) {
  const { supabase, user } = await exigirMecanico("/mecanico/historial");
  const pagina = leerPagina(valor(await searchParams, "pagina"));
  const { data: ficha } = await supabase.from("mecanicos").select("id").eq("user_id", user.id).maybeSingle();
  const lista = await listarVouchers(supabase, { grupo: "historial", mecanico: ficha?.id as string | undefined, limite: TAMANO_PAGINA, desplazamiento: (pagina - 1) * TAMANO_PAGINA });
  const hoy = hoyEnMexicoIso();

  return (
    <main className="shell admin-page tll-angosto">
      <h1>Historial</h1>
      {lista.filas.length === 0 ? (
        <div className="vacio">
          <h2>Sin trabajos cerrados</h2>
          <p>Las bicis entregadas y los trabajos cancelados quedan aquí.</p>
        </div>
      ) : (
        <ul className="tll-lista-movil">
          {lista.filas.map((v) => (
            <FilaMecanico key={v.id} v={v} hoy={hoy} />
          ))}
        </ul>
      )}
      <Paginacion pagina={pagina} total={lista.total} enlace={(n) => `/mecanico/historial?pagina=${n}`} etiqueta="Páginas del historial" />
    </main>
  );
}
