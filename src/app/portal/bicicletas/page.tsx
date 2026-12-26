import type { Metadata } from "next";
import Link from "next/link";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { listarBicicletas, listarCuentasPropias, listarVouchers } from "../../../modules/taller/datos";
import { abierto, fichaBici, textoEstado, tonoEstado } from "../../../modules/taller/estados";
import { Topografia } from "../../../shared/topografia";

export const metadata: Metadata = { title: "Mis bicis" };

export default async function BicicletasPage() {
  const { supabase } = await exigirSesionFamiliar("/portal/bicicletas");
  const cuentas = await listarCuentasPropias(supabase);
  const [bicis, listas] = await Promise.all([
    listarBicicletas(supabase, cuentas.map((c) => c.id)),
    Promise.all(cuentas.map((c) => listarVouchers(supabase, { grupo: "todos", familia: c.id, limite: 100 }))),
  ]);
  const trabajos = listas.flatMap((l) => l.filas);
  const activas = bicis.filter((b) => !b.archivada_en);
  const archivadas = bicis.filter((b) => b.archivada_en);

  return (
    <main className="shell admin-page tll-angosto">
      <header className="encabezado">
        <h1>Mis bicis</h1>
        {cuentas.length > 0 ? (
          <Link className="primary-action admin-button" href="/portal/bicicletas/nueva">
            Agregar bici
          </Link>
        ) : null}
      </header>

      {activas.length === 0 ? (
        <div className="vacio tll-vacio">
          <Topografia />
          <h2>Tu garaje está vacío</h2>
          <p>Registra tu bici una vez y el taller guardará todo lo que se le haga.</p>
        </div>
      ) : (
        <ul className="tll-garaje">
          {activas.map((b) => {
            const suyos = trabajos.filter((v) => v.bicicleta?.id === b.id);
            const enTaller = suyos.find((v) => abierto(v.estado));
            return (
              <li key={b.id}>
                <Link href={`/portal/bicicletas/${b.id}`}>
                  <strong>
                    {b.marca} {b.modelo}
                  </strong>
                  <span className="muted">{fichaBici(b)}</span>
                  <span className="tll-garaje-pie">
                    {enTaller ? (
                      <span className="estado-tag" data-tono={tonoEstado[enTaller.estado]}>
                        En el taller: {textoEstado[enTaller.estado]}
                      </span>
                    ) : (
                      <span className="muted">{suyos.length === 0 ? "Sin trabajos" : `${suyos.length} ${suyos.length === 1 ? "trabajo" : "trabajos"}`}</span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {archivadas.length > 0 ? (
        <details>
          <summary>Archivadas ({archivadas.length})</summary>
          <ul className="tll-garaje">
            {archivadas.map((b) => (
              <li key={b.id}>
                <Link href={`/portal/bicicletas/${b.id}`}>
                  <strong>
                    {b.marca} {b.modelo}
                  </strong>
                  <span className="muted">{fichaBici(b)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </main>
  );
}
