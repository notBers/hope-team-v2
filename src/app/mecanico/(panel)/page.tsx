import type { Metadata } from "next";
import { exigirMecanico } from "../../../modules/cuenta/sesion";
import { listarVouchers } from "../../../modules/taller/datos";
import { atrasado, ordenarPorUrgencia } from "../../../modules/taller/estados";
import { FilaMecanico } from "../../../modules/taller/fila-movil";
import { hoyEnMexicoIso } from "../../../modules/finanzas/planes/vigencia";

export const metadata: Metadata = { title: "Trabajos" };

export default async function TrabajosPage() {
  const { supabase, user } = await exigirMecanico("/mecanico");
  const { data: ficha } = await supabase.from("mecanicos").select("id").eq("user_id", user.id).maybeSingle();
  const lista = await listarVouchers(supabase, { grupo: "activos", mecanico: ficha?.id as string | undefined, limite: 100 });
  const hoy = hoyEnMexicoIso();
  const filas = ordenarPorUrgencia(lista.filas, hoy);
  const tarde = filas.filter((v) => atrasado(v, hoy)).length;

  return (
    <main className="shell admin-page tll-angosto">
      <header className="encabezado">
        <h1>Trabajos</h1>
        {tarde > 0 ? (
          <p className="estado-tag" data-tono="peligro">
            {tarde} {tarde === 1 ? "atrasado" : "atrasados"}
          </p>
        ) : null}
      </header>
      {filas.length === 0 ? (
        <div className="vacio">
          <h2>No tienes trabajos abiertos</h2>
          <p>Cuando el mostrador te asigne una bici, aparece aquí.</p>
        </div>
      ) : (
        <ul className="tll-lista-movil">
          {filas.map((v) => (
            <FilaMecanico key={v.id} v={v} hoy={hoy} />
          ))}
        </ul>
      )}
    </main>
  );
}
