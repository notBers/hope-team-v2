import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { detalleVoucher } from "../../../../modules/taller/datos";
import {
  clientePuedeSubirFotos,
  fichaBici,
  formatearDiaCorto,
  formatearMomento,
  nombreBici,
  numeroVoucher,
  presupuestoAprobado,
  presupuestoEnviado,
  puedeCancelarCliente,
  siguientePaso,
  textoPresupuesto,
} from "../../../../modules/taller/estados";
import { Cancelacion, RespuestaDelCliente } from "../../../../modules/taller/formularios";
import { FotosTrabajo } from "../../../../modules/taller/fotos";
import { Historial } from "../../../../modules/taller/historial";
import { CambioDePresupuesto, Desglose } from "../../../../modules/taller/presupuesto";
import { SubirFotos } from "../../../../modules/taller/subir-fotos";
import { Tramo } from "../../../../modules/taller/tramo";
import { formatMxn } from "../../../../shared/format-mxn";

export const metadata: Metadata = { title: "Tu bici en el taller" };

export default async function TrabajoPortalPage({ params }: PageProps<"/portal/taller/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirSesionFamiliar(`/portal/taller/${id}`);
  const v = await detalleVoucher(supabase, id);
  if (!v || v.acceso !== "familia") notFound();
  const { data: fila } = await supabase.from("vouchers").select("area_id").eq("id", v.id).maybeSingle();

  const paso = siguientePaso(v, "familia");
  const enviado = presupuestoEnviado(v.presupuestos);
  const aprobado = presupuestoAprobado(v.presupuestos);
  const ultimo = [...v.presupuestos].sort((a, b) => b.numero - a.numero)[0] ?? null;
  const vigente = enviado ?? aprobado ?? ultimo;
  const novedad = v.eventos.find((e) => e.tipo === "avance" && e.mensaje);
  const dinero = v.dinero;
  const debe = dinero?.pendiente_centavos ?? 0;
  const pagar = new URLSearchParams({
    ...(fila?.area_id ? { area: fila.area_id as string } : {}),
    familia: v.familia_id,
    ...(dinero?.cargo_id ? { cargo: dinero.cargo_id } : {}),
  });
  const anteriores = v.presupuestos.filter((p) => p.id !== vigente?.id);

  return (
    <main className="shell admin-page tll-angosto">
      <Link className="back-link" href="/portal/taller">
        Taller
      </Link>
      <header className="tll-titulo">
        <h1>{v.titulo}</h1>
        <p className="muted">
          {nombreBici(v.bicicleta)} · {numeroVoucher(v.numero)}
          {v.mecanico ? ` · La atiende ${v.mecanico}` : ""}
        </p>
      </header>

      <Tramo estado={v.estado} />

      <section className="tll-ahora" aria-labelledby="ahora" data-paso={paso.paso}>
        <h2 id="ahora">{paso.titulo}</h2>
        <p>{v.estado === "cancelado" ? v.motivo_cancelacion : v.estado === "entregado" && v.entregado_a ? `La recibió ${v.entregado_a}.` : paso.detalle}</p>
        {v.prometido_para && ["aprobado", "en_proceso", "en_revision", "cotizado"].includes(v.estado) ? (
          <p className="muted">Fecha prometida: {formatearDiaCorto(v.prometido_para)}</p>
        ) : null}
        {novedad ? (
          <blockquote className="tll-novedad">
            <p>{novedad.mensaje}</p>
            <footer>{formatearMomento(novedad.creado_en)}</footer>
          </blockquote>
        ) : null}
      </section>

      {dinero?.cargo_id ? (
        <section className="tll-pago" aria-label="Tu cuenta de este trabajo">
          <dl className="tll-cuenta">
            <div>
              <dt>Total</dt>
              <dd className="cifra">{formatMxn(dinero.total_centavos ?? 0)}</dd>
            </div>
            <div>
              <dt>Pagado</dt>
              <dd className="cifra">{formatMxn(dinero.pagado_centavos)}</dd>
            </div>
            <div className="tll-cuenta-saldo">
              <dt>Debes</dt>
              <dd className="cifra">{formatMxn(debe)}</dd>
            </div>
          </dl>
          {dinero.en_revision ? (
            <p className="aviso-alerta">Tu comprobante está en revisión.</p>
          ) : debe > 0 ? (
            <>
              <Link className={enviado ? "secondary-action admin-button" : "primary-action admin-button"} href={`/portal/pagos/enviar?${pagar}`}>
                Pagar {formatMxn(debe)}
              </Link>
              {dinero.vence_el ? <p className="muted">Vence {formatearDiaCorto(dinero.vence_el)}.</p> : null}
            </>
          ) : null}
        </section>
      ) : null}

      {vigente ? (
        <section className="tll-bloque" aria-labelledby="presupuesto-titulo">
          <div className="tll-bloque-cabeza">
            <h2 id="presupuesto-titulo">{enviado && aprobado ? "Cambio de presupuesto" : "Presupuesto"}</h2>
            <span className="estado-tag" data-tono={vigente.estado === "aprobado" ? "ok" : vigente.estado === "enviado" ? "oro" : vigente.estado === "rechazado" ? "peligro" : "acero"}>
              {textoPresupuesto[vigente.estado]}
            </span>
          </div>
          <p className="tll-diagnostico">{vigente.diagnostico}</p>
          {vigente.nota ? <p className="muted">{vigente.nota}</p> : null}
          {enviado && aprobado ? <CambioDePresupuesto aprobado={aprobado} propuesto={enviado} /> : <Desglose presupuesto={vigente} />}
          {vigente.estado === "rechazado" && vigente.motivo_respuesta ? <p className="muted">Tu respuesta: {vigente.motivo_respuesta}</p> : null}
          {enviado ? <RespuestaDelCliente id={v.id} presupuesto={enviado} esCambio={aprobado !== null} /> : null}
          {anteriores.length > 0 ? (
            <details>
              <summary>Versiones anteriores ({anteriores.length})</summary>
              {anteriores.map((p) => (
                <div key={p.id} className="tll-version">
                  <p>
                    Versión {p.numero} · {textoPresupuesto[p.estado]} · {formatMxn(p.total_centavos)}
                  </p>
                  <Desglose presupuesto={p} />
                </div>
              ))}
            </details>
          ) : null}
        </section>
      ) : null}

      <section className="tll-bloque" aria-labelledby="fotos-titulo">
        <h2 id="fotos-titulo">Fotos</h2>
        <FotosTrabajo fotos={v.fotos} />
        {clientePuedeSubirFotos(v.estado) ? <SubirFotos voucherId={v.id} momentos={["solicitud"]} /> : null}
      </section>

      <section className="tll-bloque" aria-labelledby="pedido-titulo">
        <h2 id="pedido-titulo">Lo que pediste</h2>
        <p className="tll-descripcion">{v.descripcion}</p>
        {v.bicicleta ? (
          <p className="muted">
            <Link className="enlace" href={`/portal/bicicletas/${v.bicicleta.id}`}>
              {nombreBici(v.bicicleta)}
            </Link>{" "}
            · {fichaBici(v.bicicleta)}
          </p>
        ) : null}
      </section>

      <section className="tll-bloque" aria-labelledby="historial-titulo">
        <h2 id="historial-titulo">Historial</h2>
        <Historial eventos={v.eventos} rol="familia" />
      </section>

      {puedeCancelarCliente(v.estado) ? <Cancelacion id={v.id} quien="familia" pagado={dinero?.pagado_centavos ?? 0} /> : null}
    </main>
  );
}
