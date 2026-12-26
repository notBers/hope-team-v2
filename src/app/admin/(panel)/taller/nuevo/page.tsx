import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { esUuid } from "../../../../../modules/academia/admin/validacion";
import { exigirArea } from "../../../../../modules/areas/areas";
import { recibirEnMostrador } from "../../../../../modules/taller/acciones";
import { ElegirBici } from "../../../../../modules/taller/campos";
import { listarBicicletas, listarRiders } from "../../../../../modules/taller/datos";
import { textoTipoTrabajo } from "../../../../../modules/taller/estados";
import { tiposTrabajo } from "../../../../../modules/taller/validacion";
import { hoyEnMexicoIso } from "../../../../../modules/finanzas/planes/vigencia";
import { FormularioBusqueda } from "../../../../../shared/listado";
import { leerBusqueda, valor } from "../../../../../shared/listados";

export const metadata: Metadata = { title: "Recibir bici" };

export default async function RecibirPage({ searchParams }: PageProps<"/admin/taller/nuevo">) {
  const { supabase, puedeGestionar } = await exigirArea("/admin/taller/nuevo", "taller");
  if (!puedeGestionar) notFound();
  const p = await searchParams;
  const elegida = valor(p, "cuenta");

  if (!esUuid(elegida)) {
    const q = leerBusqueda(valor(p, "q"));
    let consulta = supabase.from("familias").select("id, nombre").is("archivado_en", null).order("nombre").limit(20);
    if (q) consulta = consulta.ilike("nombre", `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const { data, error } = await consulta;
    if (error) throw new Error(`No se pudieron cargar las cuentas: ${error.message}`);
    return (
      <main className="shell admin-page tll-angosto">
        <Link className="back-link" href="/admin/taller">
          Taller
        </Link>
        <header className="encabezado">
          <h1>¿De quién es la bici?</h1>
          <Link className="secondary-action admin-button" href="/admin/familias/nueva">
            Cuenta nueva
          </Link>
        </header>
        <FormularioBusqueda ruta="/admin/taller/nuevo" etiqueta="Buscar cuenta por nombre" q={q} restablecer={q ? "/admin/taller/nuevo" : null} />
        {data.length === 0 ? (
          <p className="empty-note">No hay cuentas con ese nombre. Crea la cuenta y vuelve a recibir la bici.</p>
        ) : (
          <ul className="tll-cuentas">
            {data.map((f) => (
              <li key={f.id}>
                <Link href={`/admin/taller/nuevo?cuenta=${f.id}`}>{f.nombre}</Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    );
  }

  const { data: cuenta } = await supabase.from("familias").select("id, nombre").eq("id", elegida).is("archivado_en", null).maybeSingle();
  if (!cuenta) notFound();
  const [bicis, riders] = await Promise.all([listarBicicletas(supabase, [elegida]), listarRiders(supabase, [elegida])]);

  return (
    <main className="shell admin-page tll-angosto">
      <Link className="back-link" href="/admin/taller/nuevo">
        Cambiar de cuenta
      </Link>
      <header className="encabezado">
        <h1>Recibir bici de {cuenta.nombre}</h1>
      </header>
      <FormularioAccion accion={recibirEnMostrador} boton="Abrir voucher" enviando="Abriendo…" etiqueta="Recepción" className="tll-alta">
        <input type="hidden" name="familia" value={cuenta.id} />
        <input type="hidden" name="clave" value={randomUUID()} />
        <ElegirBici bicis={bicis.filter((b) => !b.archivada_en)} idNueva={randomUUID()} />
        {riders.length > 0 ? (
          <div className="field">
            <label htmlFor="alumno">Quién la usa (opcional)</label>
            <select id="alumno" name="alumno" defaultValue="">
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
          <label htmlFor="titulo">Qué necesita</label>
          <input id="titulo" name="titulo" maxLength={120} placeholder="Servicio general, freno trasero…" autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="descripcion">Qué le pasa, en palabras del cliente</label>
          <textarea id="descripcion" name="descripcion" rows={4} maxLength={2000} />
        </div>
        <div className="tll-campos">
          <div className="field">
            <label htmlFor="tipo">Tipo de trabajo</label>
            <select id="tipo" name="tipo" defaultValue="mecanico">
              {tiposTrabajo.map((t) => (
                <option key={t} value={t}>
                  {textoTipoTrabajo[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="fecha">La quiere para (opcional)</label>
            <input id="fecha" name="fecha" type="date" min={hoyEnMexicoIso()} />
          </div>
        </div>
        <p className="field-help">Las fotos de recepción se agregan en la ficha, al abrir el voucher.</p>
      </FormularioAccion>
    </main>
  );
}
