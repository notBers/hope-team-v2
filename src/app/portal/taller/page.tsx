import type { Metadata } from "next";
import Link from "next/link";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { listarCuentasPropias, listarVouchers } from "../../../modules/taller/datos";
import { abierto, formatearDiaCorto, nombreBici, numeroVoucher, textoEstado, tonoEstado } from "../../../modules/taller/estados";
import { TramoMini } from "../../../modules/taller/tramo";
import type { Fila } from "../../../modules/taller/tipos";
import { formatMxn } from "../../../shared/format-mxn";
import { Topografia } from "../../../shared/topografia";
import { valor } from "../../../shared/listados";

export const metadata: Metadata = { title: "Taller" };

function frase(v: Fila): string {
  if (v.por_aprobar) return "Tienes un presupuesto por aprobar";
  if (v.estado === "listo") return "Ya puedes pasar por ella";
  if (v.estado === "solicitado") return "El taller la va a revisar";
  if (v.estado === "en_revision") return "La están revisando";
  if (v.estado === "entregado") return "Trabajo terminado";
  if (v.estado === "cancelado") return "Sin trabajo pendiente";
  return v.prometido_para ? `Prometida para el ${formatearDiaCorto(v.prometido_para)}` : "En la fila del taller";
}

export default async function TallerPortalPage({ searchParams }: PageProps<"/portal/taller">) {
  const { supabase } = await exigirSesionFamiliar("/portal/taller");
  const historial = valor(await searchParams, "ver") === "historial";
  const cuentas = await listarCuentasPropias(supabase);
  const listas = await Promise.all(cuentas.map((c) => listarVouchers(supabase, { grupo: historial ? "historial" : "activos", familia: c.id, limite: 50 })));
  const filas = listas.flatMap((l) => l.filas).sort((a, b) => Number(b.por_aprobar) - Number(a.por_aprobar) || b.numero - a.numero);

  return (
    <main className="shell admin-page tll-angosto">
      <header className="encabezado">
        <h1>Taller</h1>
        {cuentas.length > 0 ? (
          <Link className="primary-action admin-button" href="/portal/taller/nuevo">
            Pedir servicio
          </Link>
        ) : null}
      </header>
      <nav className="admin-tabs" aria-label="Trabajos">
        <Link href="/portal/taller" aria-current={historial ? undefined : "page"}>
          En el taller
        </Link>
        <Link href="/portal/taller?ver=historial" aria-current={historial ? "page" : undefined}>
          Historial
        </Link>
      </nav>

      {filas.length === 0 ? (
        <div className="vacio tll-vacio">
          <Topografia />
          <h2>{historial ? "Aún no hay trabajos terminados" : "Tu bici no está en el taller"}</h2>
          <p>{historial ? "Aquí quedará lo que le hayan hecho a tus bicis." : "Cuenta qué le pasa, adjunta una foto y sigue cada etapa desde tu teléfono."}</p>
          {!historial && cuentas.length > 0 ? (
            <Link className="secondary-action admin-button" href="/portal/taller/nuevo">
              Pedir servicio
            </Link>
          ) : null}
        </div>
      ) : (
        <ul className="tll-trabajos">
          {filas.map((v) => (
            <li key={v.id}>
              <Link href={`/portal/taller/${v.id}`}>
                {v.foto_id ? (
                  // eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el acceso
                  <img src={`/taller/foto/${v.foto_id}`} alt="" width={72} height={72} loading="lazy" />
                ) : null}
                <span className="tll-trabajo-texto">
                  <strong>{v.titulo}</strong>
                  <span className="muted">
                    {nombreBici(v.bicicleta)} · {numeroVoucher(v.numero)}
                  </span>
                  <span className={v.por_aprobar ? "tll-atencion" : undefined}>{frase(v)}</span>
                  <span className="tll-trabajo-pie">
                    <span className="estado-tag" data-tono={tonoEstado[v.estado]}>
                      {textoEstado[v.estado]}
                    </span>
                    <TramoMini estado={v.estado} />
                    {(v.pendiente_centavos ?? 0) > 0 ? <span className="cifra">Debes {formatMxn(v.pendiente_centavos!)}</span> : null}
                    {!abierto(v.estado) && v.total_centavos != null && v.cargo_id ? <span className="cifra muted">{formatMxn(v.total_centavos)}</span> : null}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
