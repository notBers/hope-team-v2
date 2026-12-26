import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { exigirMecanico } from "../../../../../modules/cuenta/sesion";
import { guardarPresupuesto } from "../../../../../modules/taller/acciones";
import { detalleVoucher } from "../../../../../modules/taller/datos";
import { EditorPresupuesto } from "../../../../../modules/taller/editor-presupuesto";
import {
  abierto,
  atrasado,
  fichaBici,
  formatearDiaCorto,
  nombreBici,
  numeroVoucher,
  presupuestoAprobado,
  presupuestoBase,
  presupuestoEnviado,
  puedePresupuestar,
  siguientePaso,
  textoPresupuesto,
} from "../../../../../modules/taller/estados";
import { CambiarEtapa, NotaDeAvance } from "../../../../../modules/taller/formularios";
import { FotosTrabajo } from "../../../../../modules/taller/fotos";
import { Historial } from "../../../../../modules/taller/historial";
import { Desglose } from "../../../../../modules/taller/presupuesto";
import { SubirFotos } from "../../../../../modules/taller/subir-fotos";
import { Tramo } from "../../../../../modules/taller/tramo";
import { hoyEnMexicoIso } from "../../../../../modules/finanzas/planes/vigencia";

export const metadata: Metadata = { title: "Trabajo" };

export default async function TrabajoPage({ params }: PageProps<"/mecanico/vouchers/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirMecanico(`/mecanico/vouchers/${id}`);
  const v = await detalleVoucher(supabase, id);
  if (!v || v.acceso === "familia") notFound();

  const hoy = hoyEnMexicoIso();
  const paso = siguientePaso(v, "mecanico");
  const base = presupuestoBase(v.presupuestos);
  const enviado = presupuestoEnviado(v.presupuestos);
  const vivo = abierto(v.estado);
  const presupuestable = puedePresupuestar(v.estado);
  // Quien no cotiza no puede pisar un presupuesto que ya está con el cliente.
  const diagnosticable = presupuestable && !v.puede_cotizar && !enviado;

  return (
    <main className="shell admin-page tll-angosto tll-mecanica">
      <Link className="back-link" href="/mecanico">
        Trabajos
      </Link>
      <header className="tll-titulo">
        <h1>{nombreBici(v.bicicleta)}</h1>
        <p>
          <span className="cifra muted">{numeroVoucher(v.numero)}</span> {v.titulo}
        </p>
        {v.prometido_para && vivo ? (
          <p className="tll-fecha" data-tarde={atrasado(v, hoy) || undefined}>
            {atrasado(v, hoy) ? "Atrasada, era para el" : "Prometida para el"} {formatearDiaCorto(v.prometido_para)}
          </p>
        ) : null}
      </header>

      <Tramo estado={v.estado} />

      <section className="tll-siguiente" aria-labelledby="siguiente" data-paso={paso.paso}>
        <h2 id="siguiente">{paso.titulo}</h2>
        <p>{v.estado === "cancelado" ? v.motivo_cancelacion : paso.detalle}</p>
        {v.estado === "solicitado" ? <CambiarEtapa v={v} a="en_revision" boton="Empezar revisión" /> : null}
        {paso.paso === "presupuestar" || paso.paso === "diagnosticar" ? (
          <a className="primary-action admin-button" href="#diagnostico">
            {paso.paso === "presupuestar" ? "Cotizar" : "Escribir diagnóstico"}
          </a>
        ) : null}
        {v.estado === "aprobado" && !enviado ? <CambiarEtapa v={v} a="en_proceso" boton="Empezar trabajo" /> : null}
        {v.estado === "en_proceso" && !enviado ? <CambiarEtapa v={v} a="listo" boton="Marcar como lista" mensaje={{ etiqueta: "Mensaje para el cliente (opcional)" }} /> : null}
        {v.estado === "en_proceso" && enviado ? <p className="aviso-alerta">Hay un cambio de presupuesto esperando al cliente.</p> : null}
        {v.estado === "listo" ? (
          <details>
            <summary>Regresar al taller</summary>
            <CambiarEtapa v={v} a="en_proceso" boton="Regresar a trabajo" secundario mensaje={{ etiqueta: "Por qué vuelve" }} />
          </details>
        ) : null}
      </section>

      <section className="tll-bloque" aria-labelledby="pedido-titulo">
        <h2 id="pedido-titulo">Lo que pide el cliente</h2>
        <p className="tll-descripcion">{v.descripcion}</p>
        {v.bicicleta ? (
          <p className="muted">
            {fichaBici(v.bicicleta)}
            {v.bicicleta.serie ? ` · Serie ${v.bicicleta.serie}` : ""}
            {v.bicicleta.notas ? <span className="tll-nota-bici">{v.bicicleta.notas}</span> : null}
          </p>
        ) : null}
      </section>

      <section className="tll-bloque" aria-labelledby="fotos-titulo">
        <h2 id="fotos-titulo">Fotos</h2>
        {v.estado !== "cancelado" ? (
          <SubirFotos voucherId={v.id} momentos={["recepcion", "diagnostico", "trabajo", "entrega"]} inicial={v.estado === "solicitado" ? "recepcion" : v.estado === "en_revision" || v.estado === "cotizado" ? "diagnostico" : v.estado === "listo" || v.estado === "entregado" ? "entrega" : "trabajo"} />
        ) : null}
        <FotosTrabajo fotos={v.fotos} />
      </section>

      {vivo ? (
        <section className="tll-bloque" aria-labelledby="notas-titulo">
          <h2 id="notas-titulo">Nota rápida</h2>
          <NotaDeAvance id={v.id} />
        </section>
      ) : null}

      <section className="tll-bloque" id="diagnostico" aria-labelledby="diagnostico-titulo">
        <div className="tll-bloque-cabeza">
          <h2 id="diagnostico-titulo">{v.puede_cotizar ? "Diagnóstico y presupuesto" : "Diagnóstico"}</h2>
          {base ? <span className="estado-tag" data-tono={base.estado === "aprobado" ? "ok" : base.estado === "enviado" ? "oro" : "acero"}>{textoPresupuesto[base.estado]}</span> : null}
        </div>
        {base?.estado === "rechazado" && base.motivo_respuesta ? <p className="aviso-alerta">El cliente respondió: {base.motivo_respuesta}</p> : null}
        {base ? (
          <>
            <p className="tll-diagnostico">{base.diagnostico}</p>
            {base.lineas.length > 0 ? <Desglose presupuesto={base} /> : null}
          </>
        ) : null}
        {presupuestable && v.puede_cotizar ? (
          <details className="tll-editar" open={!base || base.estado === "borrador" || base.estado === "rechazado" || undefined}>
            <summary>{base ? "Editar presupuesto" : "Escribir presupuesto"}</summary>
            {enviado ? <p className="aviso-alerta">Si guardas otra versión, la que está con el cliente queda sin efecto.</p> : null}
            <EditorPresupuesto
              key={base?.id ?? "nuevo"}
              voucherId={v.id}
              version={v.version}
              clave={randomUUID()}
              diagnostico={base?.diagnostico ?? ""}
              nota={base?.nota ?? ""}
              lineas={base?.lineas ?? []}
              esCambio={presupuestoAprobado(v.presupuestos) !== null}
            />
          </details>
        ) : null}
        {diagnosticable ? (
          <FormularioAccion key={base?.id ?? "nuevo"} accion={guardarPresupuesto.bind(null, v.id)} boton="Guardar diagnóstico" enviando="Guardando…" etiqueta="Diagnóstico">
            <input type="hidden" name="version" value={v.version} />
            <input type="hidden" name="clave" value={randomUUID()} />
            <input type="hidden" name="nota" value={base?.nota ?? ""} />
            {/* Los conceptos que ya hubiera capturado el mostrador se conservan. */}
            <input type="hidden" name="lineas" value={JSON.stringify(base?.estado === "borrador" ? base.lineas.map(({ tipo, descripcion, variante_id, cantidad, precio_centavos }) => ({ tipo, descripcion, variante_id, cantidad, precio_centavos })) : [])} />
            <div className="field">
              <label htmlFor="diagnostico-texto">Qué encontraste</label>
              <textarea id="diagnostico-texto" name="diagnostico" rows={5} maxLength={2000} defaultValue={base?.diagnostico ?? ""} />
            </div>
            <p className="field-help">La administración del taller arma y envía el presupuesto.</p>
          </FormularioAccion>
        ) : null}
        {!base && !presupuestable ? <p className="muted">{v.estado === "solicitado" ? "Empieza la revisión para anotar el diagnóstico." : "Sin diagnóstico."}</p> : null}
      </section>

      <section className="tll-bloque" aria-labelledby="historial-titulo">
        <h2 id="historial-titulo">Historial</h2>
        <Historial eventos={v.eventos} rol="mecanico" />
      </section>
    </main>
  );
}
