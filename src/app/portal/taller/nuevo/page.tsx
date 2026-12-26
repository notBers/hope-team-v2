import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { ElegirBici } from "../../../../modules/taller/campos";
import { listarBicicletas, listarCuentasPropias, listarRiders } from "../../../../modules/taller/datos";
import { SolicitudDeServicio } from "../../../../modules/taller/solicitud";
import { hoyEnMexicoIso } from "../../../../modules/finanzas/planes/vigencia";
import { valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Pedir servicio" };

export default async function NuevoTrabajoPage({ searchParams }: PageProps<"/portal/taller/nuevo">) {
  const { supabase } = await exigirSesionFamiliar("/portal/taller/nuevo");
  const p = await searchParams;
  const cuentas = await listarCuentasPropias(supabase);
  const bicis = await listarBicicletas(supabase, cuentas.map((c) => c.id));
  const preferida = valor(p, "bici");
  const cuenta = cuentas.find((c) => c.id === (bicis.find((b) => b.id === preferida)?.familia_id ?? valor(p, "cuenta"))) ?? cuentas[0];
  const riders = cuenta ? await listarRiders(supabase, [cuenta.id]) : [];

  return (
    <main className="shell admin-page tll-angosto">
      <Link className="back-link" href="/portal/taller">
        Taller
      </Link>
      <h1>Pedir servicio</h1>
      {!cuenta ? (
        <p className="empty-note">Tu acceso todavía no tiene una cuenta ligada. Pídele a Hope Team que la revise.</p>
      ) : (
        <>
          {cuentas.length > 1 ? (
            <nav className="admin-tabs" aria-label="Cuenta">
              {cuentas.map((c) => (
                <Link key={c.id} href={`/portal/taller/nuevo?cuenta=${c.id}`} aria-current={c.id === cuenta.id ? "page" : undefined}>
                  {c.nombre}
                </Link>
              ))}
            </nav>
          ) : null}
          <SolicitudDeServicio key={cuenta.id}>
            <input type="hidden" name="familia" value={cuenta.id} />
            <input type="hidden" name="clave" value={randomUUID()} />
            <ElegirBici bicis={bicis.filter((b) => b.familia_id === cuenta.id && !b.archivada_en)} idNueva={randomUUID()} preferida={preferida} />
            {riders.length > 0 ? (
              <div className="field">
                <label htmlFor="alumno">Quién la usa</label>
                <select id="alumno" name="alumno" defaultValue={riders.length === 1 ? riders[0].id : ""}>
                  <option value="">Sin especificar</option>
                  {riders.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nombre}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="field">
              <label htmlFor="titulo">¿Qué necesita?</label>
              <input id="titulo" name="titulo" maxLength={120} placeholder="Servicio general, frenos, cambios…" autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="descripcion">Cuéntanos qué le pasa</label>
              <textarea id="descripcion" name="descripcion" rows={4} maxLength={2000} placeholder="Qué hace, desde cuándo y si hubo alguna caída." />
            </div>
            <div className="field">
              <label htmlFor="fecha">¿Para cuándo la necesitas? (opcional)</label>
              <input id="fecha" name="fecha" type="date" min={hoyEnMexicoIso()} />
            </div>
          </SolicitudDeServicio>
        </>
      )}
    </main>
  );
}
