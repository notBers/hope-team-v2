import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { avisosFamiliares } from "../../../modules/comunicacion/avisos/datos";
import { exigirSesionFamiliar } from "../../../modules/cuenta/sesion";
import { diaCorto, diaDe, horaMx, hoyMexico, sumarDias } from "../../../modules/tablero/datos";
import { formatMxn } from "../../../shared/format-mxn";
import { Icono } from "../../../shared/iconos";
import { Topografia } from "../../../shared/topografia";

export const metadata: Metadata = { title: "Inicio" };

type Sesion = { id: string; tipo: string; titulo: string | null; inicio: string; estado: string; categorias: string[]; ubicacion: string | null; punto_encuentro: string | null };
type Cuenta = { area_id: string; clave: string; nombre: string; responsable: string; a_favor_centavos: number; pendiente_centavos: number; vencido_centavos: number; proximo_vencimiento: string | null; en_revision_centavos: number };
type Trabajo = { id: string; numero: number; titulo: string; estado: string; prometido_para: string | null; bicicletas: { marca: string; modelo: string } | null; voucher_presupuestos: { estado: string; total_centavos: number }[] };
type Rider = { id: string; nombres: string; apellidos: string; estado: string; matriculas: { matricula_planes: { vigente_desde: string; vigente_hasta: string | null; planes: { nombre: string } | null }[] }[] };

const competitivas = new Set(["carrera", "competencia", "campamento"]);
const pasos = ["solicitado", "en_revision", "cotizado", "aprobado", "en_proceso", "listo"];
const textoEstado: Record<string, string> = { solicitado: "Recibido", en_revision: "En revisión", cotizado: "Presupuesto listo", aprobado: "Autorizado", en_proceso: "En proceso", listo: "Lista para recoger" };

const diaLargo = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Mexico_City" });
function cuando(inicio: string, hoy: string) {
  const dia = diaDe(inicio);
  if (dia === hoy) return "Hoy";
  if (dia === sumarDias(hoy, 1)) return "Mañana";
  const texto = diaLargo.format(new Date(inicio)).replace(",", "");
  return texto[0].toUpperCase() + texto.slice(1);
}
const diasPara = (iso: string, hoy: string) => Math.round((Date.parse(diaDe(iso)) - Date.parse(hoy)) / 86400000);

export default async function InicioPage() {
  const { supabase } = await exigirSesionFamiliar("/portal/inicio");
  const hoy = hoyMexico();
  const [familia, riders, agenda, trabajos, avisos] = await Promise.all([
    supabase.from("familias").select("id, nombre").order("creado_en").limit(1).maybeSingle(),
    supabase.from("alumnos").select("id, nombres, apellidos, estado, matriculas(matricula_planes(vigente_desde, vigente_hasta, planes(nombre)))").order("nombres"),
    supabase.rpc("calendario_visible", { p_desde: hoy, p_hasta: sumarDias(hoy, 60) }),
    supabase.from("vouchers").select("id, numero, titulo, estado, prometido_para, bicicletas(marca, modelo), voucher_presupuestos(estado, total_centavos)").not("estado", "in", "(entregado,cancelado)").order("creado_en", { ascending: false }).limit(4),
    avisosFamiliares(supabase),
  ]);
  for (const r of [familia, riders, agenda, trabajos]) if (r.error) throw new Error(`No se pudo leer el inicio: ${r.error.message}`);
  const cuentas = familia.data ? ((await supabase.rpc("cuentas_por_area", { p_familia: familia.data.id })).data as Cuenta[] | null) ?? [] : [];

  const ahora = new Date().toISOString();
  const sesiones = ((agenda.data ?? []) as Sesion[]).filter((s) => s.estado !== "cancelada" && new Date(s.inicio).toISOString() > ahora);
  const proxima = sesiones[0];
  const carrera = sesiones.find((s) => competitivas.has(s.tipo) && s.id !== proxima?.id);
  const lista = (riders.data ?? []) as unknown as Rider[];
  const nombre = lista.length === 1 ? lista[0].nombres : (familia.data?.nombre ?? "");
  const abiertos = (trabajos.data ?? []) as unknown as Trabajo[];
  const porAutorizar = abiertos.filter((t) => t.voucher_presupuestos.some((p) => p.estado === "enviado"));
  const nuevos = avisos.filter((a) => !a.visto);

  return (
    <main className="inicio">
      <section className="cima" aria-labelledby="saludo">
        <div className="cima-foto">
          <Image src="/marca/servicio.jpg" alt="" fill priority sizes="(max-width: 760px) 100vw, 60vw" />
        </div>
        <Topografia />
        <div className="cima-texto">
          <h1 id="saludo">Hola{nombre ? `, ${nombre}` : ""}</h1>
          {proxima ? (
            <Link className="proxima" href={`/portal/calendario?dia=${diaDe(proxima.inicio)}`}>
              <span className="proxima-dia">
                {cuando(proxima.inicio, hoy)} a las {horaMx(proxima.inicio)}
              </span>
              <strong>{proxima.titulo ?? "Entrenamiento"}</strong>
              <span className="proxima-lugar">
                <Icono nombre="montana" /> {[proxima.punto_encuentro, proxima.ubicacion].filter(Boolean).join(", ") || "Lugar por confirmar"}
              </span>
            </Link>
          ) : (
            <p className="proxima-lugar">Todavía no hay salidas programadas. Cuando el equipo publique la próxima, aparecerá aquí.</p>
          )}
          {carrera ? (
            <p className="cuenta-atras">
              <strong className="cifra">{diasPara(carrera.inicio, hoy)}</strong>
              <span>
                días para
                <b>{carrera.titulo}</b>
              </span>
            </p>
          ) : null}
        </div>
      </section>

      <div className="shell inicio-cuerpo">
        {porAutorizar.map((t) => (
          <Link key={t.id} className="llamado" href={`/portal/taller/${t.id}`}>
            <span>
              <strong>Tu presupuesto está listo</strong>
              {t.bicicletas ? `${t.bicicletas.marca} ${t.bicicletas.modelo}: ` : ""}
              {t.titulo}
            </span>
            <span className="cifra">{formatMxn(t.voucher_presupuestos.find((p) => p.estado === "enviado")!.total_centavos)}</span>
            <span className="llamado-accion">Revisar y responder</span>
          </Link>
        ))}

        <section className="cuentas" aria-label="Tus cuentas">
          {cuentas.map((c) => (
            <article key={c.area_id} data-area={c.clave}>
              <h2>{c.nombre}</h2>
              <p className="cuentas-monto cifra">{formatMxn(c.pendiente_centavos)}</p>
              <p className="cuentas-nota" data-tono={c.vencido_centavos > 0 && c.en_revision_centavos === 0 ? "peligro" : undefined}>
                {c.en_revision_centavos > 0
                  ? `Tu comprobante de ${formatMxn(c.en_revision_centavos)} está en revisión`
                  : c.vencido_centavos > 0
                    ? `${formatMxn(c.vencido_centavos)} vencido`
                    : c.pendiente_centavos > 0
                      ? `Vence el ${diaCorto(c.proximo_vencimiento!)}`
                      : "Al corriente"}
              </p>
              {c.a_favor_centavos > 0 ? <p className="cuentas-nota">{formatMxn(c.a_favor_centavos)} a favor</p> : null}
              <div className="cuentas-acciones">
                {c.pendiente_centavos > 0 && c.en_revision_centavos < c.pendiente_centavos ? (
                  <Link className="primary-action" href={`/portal/pagos/enviar?area=${c.area_id}`}>
                    Enviar comprobante
                  </Link>
                ) : null}
                <Link className="enlace" href={`/portal/pagos?area=${c.area_id}`}>
                  Ver cuenta
                </Link>
              </div>
            </article>
          ))}
        </section>

        <div className="inicio-rejilla">
          <section aria-labelledby="t-agenda">
            <div className="bloque-titulo">
              <h2 id="t-agenda">Próximas salidas</h2>
              <Link className="enlace" href="/portal/calendario">
                Calendario
              </Link>
            </div>
            {sesiones.length < 2 ? (
              <p className="empty-note">No hay más fechas publicadas.</p>
            ) : (
              <ul className="filas">
                {sesiones.slice(1, 6).map((s) => (
                  <li key={s.id}>
                    <Link href={`/portal/calendario?dia=${diaDe(s.inicio)}`}>
                      <span>
                        {s.titulo ?? "Entrenamiento"}
                        <small>{s.punto_encuentro ?? s.ubicacion ?? "Lugar por confirmar"}</small>
                      </span>
                      <span className="cifra">
                        {diaCorto(diaDe(s.inicio))} {horaMx(s.inicio)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="t-taller">
            <div className="bloque-titulo">
              <h2 id="t-taller">Tu bici en el taller</h2>
              <Link className="enlace" href="/portal/taller">
                Taller
              </Link>
            </div>
            {abiertos.length === 0 ? (
              <div className="vacio-accion">
                <p>Ninguna bici en servicio.</p>
                <Link className="secondary-action" href="/portal/taller/nuevo">
                  Pedir servicio
                </Link>
              </div>
            ) : (
              <ul className="trabajos">
                {abiertos.map((t) => {
                  const paso = pasos.indexOf(t.estado);
                  return (
                    <li key={t.id}>
                      <Link href={`/portal/taller/${t.id}`}>
                        <span className="trabajos-bici">{t.bicicletas ? `${t.bicicletas.marca} ${t.bicicletas.modelo}` : t.titulo}</span>
                        <span className="trabajos-estado">
                          {textoEstado[t.estado]}
                          {t.prometido_para && t.estado !== "listo" ? `, para el ${diaCorto(t.prometido_para)}` : ""}
                        </span>
                        <span className="trabajos-avance" aria-hidden="true">
                          {pasos.map((p, i) => (
                            <i key={p} data-hecho={i <= paso ? "" : undefined} />
                          ))}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="t-plan">
            <div className="bloque-titulo">
              <h2 id="t-plan">{lista.length > 1 ? "Riders y planes" : "Tu plan"}</h2>
              <Link className="enlace" href="/portal/plan">
                Mi plan
              </Link>
            </div>
            <ul className="filas">
              {lista.map((r) => {
                const planes = r.matriculas
                  .flatMap((m) => m.matricula_planes)
                  .filter((p) => p.vigente_desde <= hoy && (!p.vigente_hasta || p.vigente_hasta >= hoy))
                  .map((p) => p.planes?.nombre);
                return (
                  <li key={r.id}>
                    <Link href={`/portal/alumnos/${r.id}`}>
                      <span>
                        {r.nombres} {r.apellidos}
                        <small>{planes.filter(Boolean).join(", ") || "Sin plan activo"}</small>
                      </span>
                      <span className="estado-tag" data-tono={r.estado === "activo" ? "ok" : "alerta"}>
                        {r.estado === "activo" ? "Activo" : r.estado === "suspendido" ? "Suspendido" : "Baja"}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="t-avisos">
            <div className="bloque-titulo">
              <h2 id="t-avisos">Avisos</h2>
              <Link className="enlace" href="/portal/avisos">
                {nuevos.length > 0 ? `${nuevos.length} sin leer` : "Ver todos"}
              </Link>
            </div>
            {avisos.length === 0 ? (
              <p className="empty-note">Sin avisos por ahora.</p>
            ) : (
              <ul className="filas">
                {avisos.slice(0, 3).map((a) => (
                  <li key={a.id}>
                    <Link href={`/portal/avisos/${a.id}`}>
                      <span>{a.titulo}</span>
                      {a.visto ? null : <span className="estado-tag" data-tono="oro">Nuevo</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <nav className="atajos" aria-label="Accesos rápidos">
          {(
            [
              ["/portal/tienda", "Tienda", "Refacciones, protección y ropa", "/marca/barrita.jpg"],
              ["/portal/servicios", "Servicios", "Transporte, comida, pensión y entrenamientos", "/marca/transporte.jpg"],
              ["/portal/taller/nuevo", "Pedir taller", "Cuéntanos qué le pasa a tu bici", "/marca/servicio.jpg"],
            ] as const
          ).map(([href, titulo, texto, foto]) => (
            <Link key={href} href={href}>
              <Image src={foto} alt="" fill sizes="(max-width: 760px) 100vw, 33vw" />
              <strong>{titulo}</strong>
              <span>{texto}</span>
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
