import type { Metadata } from "next";
import Link from "next/link";
import { listarAlumnosVinculados } from "../../../modules/academia/alumnos";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { listarPlanesFamilia, type PlanFamilia } from "../../../modules/finanzas/cobros/datos";
import { describirBeneficio, describirPeriodo, type BeneficioCopia } from "../../../modules/finanzas/cobros/saldos";
import { siguienteCargo } from "../../../modules/finanzas/planes/siguiente";
import { formatearDia, hoyEnMexicoIso, textoPeriodicidad } from "../../../modules/finanzas/planes/vigencia";
import { formatMxn } from "../../../shared/format-mxn";

export const metadata: Metadata = { title: "Mi plan" };

type CargoPlan = {
  id: string;
  alumno_id: string;
  area_id: string;
  plan_nombre: string;
  periodo_desde: string;
  periodo_hasta: string;
  vence_el: string;
  importe_centavos: number;
  beneficios: BeneficioCopia[];
  aplicaciones_pago: { importe_centavos: number }[];
};

type Solicitud = {
  id: string;
  area_id: string;
  alumno_id: string | null;
  servicio: string;
  cantidad: number;
  importe_centavos: number | null;
  fecha_deseada: string | null;
  estado: "solicitada" | "aprobada" | "rechazada" | "cancelada" | "atendida";
  motivo: string | null;
  voucher_id: string | null;
  creado_en: string;
};

const textoSolicitud: Record<Solicitud["estado"], string> = {
  solicitada: "Por confirmar",
  aprobada: "Confirmado",
  rechazada: "No se pudo",
  cancelada: "Cancelado",
  atendida: "Realizado",
};
const tonoSolicitud: Record<Solicitud["estado"], string | undefined> = {
  solicitada: "oro",
  aprobada: "ok",
  rechazada: "peligro",
  cancelada: undefined,
  atendida: "ok",
};

export default async function MiPlanPage() {
  const { supabase } = await exigirSesionFamiliar("/portal/plan");
  const [alumnos, planes, areas, cargos, solicitudes] = await Promise.all([
    listarAlumnosVinculados(supabase),
    listarPlanesFamilia(supabase),
    supabase.from("areas_financieras").select("id, nombre, responsable"),
    supabase
      .from("cargos")
      .select("id, alumno_id, area_id, plan_nombre, periodo_desde, periodo_hasta, vence_el, importe_centavos, beneficios, aplicaciones_pago(importe_centavos)")
      .eq("origen", "academia")
      .is("anulado_en", null)
      .order("periodo_desde", { ascending: false })
      .limit(200)
      .overrideTypes<CargoPlan[], { merge: false }>(),
    supabase
      .from("solicitudes_servicio")
      .select("id, area_id, alumno_id, servicio, cantidad, importe_centavos, fecha_deseada, estado, motivo, voucher_id, creado_en")
      .order("creado_en", { ascending: false })
      .limit(30)
      .overrideTypes<Solicitud[], { merge: false }>(),
  ]);
  if (areas.error) throw new Error(`No se pudieron leer las áreas: ${areas.error.message}`);
  if (cargos.error) throw new Error(`No se pudieron leer los cargos: ${cargos.error.message}`);
  if (solicitudes.error) throw new Error(`No se pudieron leer los servicios: ${solicitudes.error.message}`);

  const hoy = hoyEnMexicoIso();
  const nombreArea = new Map((areas.data ?? []).map((a) => [a.id as string, `${a.nombre} · ${a.responsable}`]));
  const nombreAlumno = new Map(alumnos.map((a) => [a.id, `${a.nombres} ${a.apellidos}`]));
  const varios = alumnos.length > 1;
  const porPagar = cargos.data
    .map((c) => ({ ...c, pendiente: c.importe_centavos - c.aplicaciones_pago.reduce((t, a) => t + a.importe_centavos, 0) }))
    .filter((c) => c.pendiente > 0)
    .reverse();
  const cargosDe = (p: PlanFamilia) => cargos.data.filter((c) => c.alumno_id === p.alumno_id && c.plan_nombre === p.plan);

  return (
    <main className="shell admin-page">
      <div className="encabezado">
        <h1>Mi plan</h1>
        <div className="encabezado-acciones">
          <Link className="secondary-action admin-button" href="/portal/servicios">
            Pedir un servicio
          </Link>
        </div>
      </div>

      {planes.length === 0 ? (
        <div className="vacio">
          <h2>Sin plan activo</h2>
          <p>Cuando la administración asigne un plan, aquí verás su tarifa, beneficios y próximos cargos.</p>
        </div>
      ) : (
        planes.map((plan) => {
          const propios = cargosDe(plan);
          const beneficios = propios[0]?.beneficios ?? [];
          const siguiente = siguienteCargo(plan, propios[0]?.periodo_hasta ?? null, hoy);
          return (
            <section key={`${plan.alumno_id}-${plan.plan}-${plan.vigente_desde}`} className="fin-plan" aria-label={plan.plan}>
              <div className="bloque-titulo">
                <h2>{plan.plan}</h2>
                {plan.en_pausa_hasta ? (
                  <span className="estado-tag" data-tono="alerta">
                    En pausa
                  </span>
                ) : null}
              </div>
              <p className="admin-fact">
                {varios ? `${nombreAlumno.get(plan.alumno_id) ?? ""} · ` : ""}
                {nombreArea.get(plan.area_id)}
              </p>
              <dl className="fin-datos">
                <div>
                  <dt>Tarifa</dt>
                  <dd className="cifra">
                    {plan.tarifa_centavos === null ? "Por confirmar" : formatMxn(plan.tarifa_centavos)}
                    {plan.periodicidad === "sin_confirmar" ? "" : ` · ${textoPeriodicidad[plan.periodicidad].toLowerCase()}`}
                  </dd>
                </div>
                <div>
                  <dt>Vigencia</dt>
                  <dd>
                    {plan.vigente_hasta
                      ? `${formatearDia(plan.vigente_desde)} – ${formatearDia(plan.vigente_hasta)}`
                      : `Desde el ${formatearDia(plan.vigente_desde)}`}
                  </dd>
                </div>
                {plan.en_pausa_hasta ? (
                  <div>
                    <dt>Pausa</dt>
                    <dd>Hasta el {formatearDia(plan.en_pausa_hasta)}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Beneficios</dt>
                  <dd>{beneficios.length > 0 ? beneficios.map(describirBeneficio).join("; ") : "Ninguno en tu último cargo"}</dd>
                </div>
                {siguiente ? (
                  <div>
                    <dt>Siguiente periodo</dt>
                    <dd>
                      Desde el {formatearDia(siguiente)}. El importe se confirma al emitir el cargo.
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>
          );
        })
      )}

      <section className="admin-block" aria-labelledby="proximos-titulo">
        <div className="bloque-titulo">
          <h2 id="proximos-titulo">Cargos emitidos por pagar</h2>
          <Link className="enlace" href="/portal/pagos">
            Ir a mi cuenta
          </Link>
        </div>
        {porPagar.length === 0 ? (
          <p className="empty-note">No hay mensualidades por pagar.</p>
        ) : (
          <ul className="renglones">
            {porPagar.map((c) => (
              <li key={c.id}>
                <Link href={`/portal/pagos/enviar?area=${c.area_id}&cargo=${c.id}`}>
                  <span>
                    {c.plan_nombre} · {describirPeriodo(c.periodo_desde, c.periodo_hasta)}
                    <small>
                      {varios ? `${nombreAlumno.get(c.alumno_id) ?? ""} · ` : ""}
                      {c.vence_el < hoy ? "Venció" : "Vence"} el {formatearDia(c.vence_el)}
                    </small>
                  </span>
                  <span className="cifra">{formatMxn(c.pendiente)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="admin-block" aria-labelledby="servicios-titulo">
        <div className="bloque-titulo">
          <h2 id="servicios-titulo">Servicios que has pedido</h2>
        </div>
        {solicitudes.data.length === 0 ? (
          <p className="empty-note">Todavía no has pedido servicios sueltos.</p>
        ) : (
          <ul className="renglones">
            {solicitudes.data.map((s) => (
              <li key={s.id}>
                <div>
                  <span>
                    {s.servicio}
                    {s.cantidad > 1 ? ` × ${s.cantidad}` : ""}
                    <small>
                      {nombreArea.get(s.area_id)}
                      {varios && s.alumno_id ? ` · ${nombreAlumno.get(s.alumno_id) ?? ""}` : ""}
                      {s.fecha_deseada ? ` · para el ${formatearDia(s.fecha_deseada)}` : ""}
                      {s.importe_centavos !== null ? ` · ${formatMxn(s.importe_centavos)}` : ""}
                    </small>
                    {s.motivo ? <small>Motivo: {s.motivo}</small> : null}
                    {s.voucher_id ? (
                      <small>
                        <Link className="enlace" href={`/portal/taller/${s.voucher_id}`}>
                          Ver el voucher
                        </Link>
                      </small>
                    ) : null}
                  </span>
                  <span className="estado-tag" data-tono={tonoSolicitud[s.estado]}>
                    {textoSolicitud[s.estado]}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
