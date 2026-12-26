import { randomUUID } from "node:crypto";
import { formatMxn } from "../../shared/format-mxn";
import { FormularioAccion } from "../academia/admin/formulario-accion";
import { cambiarEstado, cancelarTrabajo, entregar, registrarAvance, responderEnMostrador, responderPresupuesto } from "./acciones";
import type { Detalle, Estado, Presupuesto } from "./tipos";

// Formularios de las transiciones. La clave de operación se genera al pintarlos.

type Trabajo = Pick<Detalle, "id" | "version" | "estado">;

export function CambiarEtapa({ v, a, boton, secundario = false, mensaje }: { v: Trabajo; a: Estado; boton: string; secundario?: boolean; mensaje?: { etiqueta: string } }) {
  return (
    <FormularioAccion key={`${v.estado}-${a}`} accion={cambiarEstado.bind(null, v.id, a)} boton={boton} enviando="Guardando…" variante={secundario ? "secundario" : "principal"} etiqueta={boton}>
      <input type="hidden" name="version" value={v.version} />
      {mensaje ? (
        <div className="field">
          <label htmlFor={`msg-${a}-${v.estado}`}>{mensaje.etiqueta}</label>
          <textarea id={`msg-${a}-${v.estado}`} name="mensaje" rows={2} maxLength={1000} />
        </div>
      ) : null}
    </FormularioAccion>
  );
}

export function NotaDeAvance({ id, filas = 2 }: { id: string; filas?: number }) {
  return (
    <FormularioAccion accion={registrarAvance.bind(null, id)} boton="Agregar nota" enviando="Guardando…" variante="secundario" limpiarAlGuardar etiqueta="Agregar nota">
      <div className="field">
        <label htmlFor="avance">Nota de avance</label>
        <textarea id="avance" name="avance" rows={filas} maxLength={1000} />
      </div>
      <label className="tll-check">
        <input type="checkbox" name="visible" value="si" defaultChecked />
        La ve el cliente
      </label>
    </FormularioAccion>
  );
}

export function RespuestaEnMostrador({ id, presupuesto }: { id: string; presupuesto: Presupuesto }) {
  return (
    <FormularioAccion key={presupuesto.id} accion={responderEnMostrador.bind(null, id, presupuesto.id)} boton="Registrar respuesta" enviando="Registrando…" etiqueta="Respuesta del cliente">
      <input type="hidden" name="clave" value={randomUUID()} />
      <fieldset className="tll-opciones">
        <legend>El cliente, por {formatMxn(presupuesto.total_centavos)}</legend>
        <label>
          <input type="radio" name="respuesta" value="si" /> Autorizó
        </label>
        <label>
          <input type="radio" name="respuesta" value="no" /> No aceptó
        </label>
      </fieldset>
      <div className="field">
        <label htmlFor="constancia">Constancia</label>
        <input id="constancia" name="constancia" maxLength={300} placeholder="En mostrador, por teléfono con Ana, por WhatsApp…" autoComplete="off" />
      </div>
    </FormularioAccion>
  );
}

export function RespuestaDelCliente({ id, presupuesto, esCambio }: { id: string; presupuesto: Presupuesto; esCambio: boolean }) {
  return (
    <div className="tll-responder" key={presupuesto.id}>
      <FormularioAccion accion={responderPresupuesto.bind(null, id, presupuesto.id, true)} boton={`${esCambio ? "Aprobar el cambio" : "Aprobar"} · ${formatMxn(presupuesto.total_centavos)}`} enviando="Aprobando…">
        <input type="hidden" name="clave" value={randomUUID()} />
      </FormularioAccion>
      <details>
        <summary>No lo acepto</summary>
        <FormularioAccion accion={responderPresupuesto.bind(null, id, presupuesto.id, false)} boton={esCambio ? "Rechazar el cambio" : "Rechazar presupuesto"} enviando="Enviando…" variante="secundario" className="tll-peligro">
          <input type="hidden" name="clave" value={randomUUID()} />
          <div className="field">
            <label htmlFor="motivo-rechazo">¿Por qué? El taller lo leerá.</label>
            <textarea id="motivo-rechazo" name="motivo" rows={3} maxLength={500} />
          </div>
        </FormularioAccion>
      </details>
    </div>
  );
}

export function Entrega({ v, pendiente, cliente }: { v: Trabajo; pendiente: number; cliente: string }) {
  return (
    <FormularioAccion key={v.version} accion={entregar.bind(null, v.id)} boton={pendiente > 0 ? "Entregar con adeudo" : "Entregar bici"} enviando="Entregando…" etiqueta="Entrega">
      <input type="hidden" name="version" value={v.version} />
      <div className="field">
        <label htmlFor="recibe">Quién la recibe</label>
        <input id="recibe" name="recibe" maxLength={120} defaultValue={cliente} autoComplete="off" />
      </div>
      {pendiente > 0 ? (
        <div className="field">
          <label htmlFor="motivo_adeudo">Faltan {formatMxn(pendiente)}. Quién autoriza entregar así y por qué</label>
          <textarea id="motivo_adeudo" name="motivo_adeudo" rows={2} maxLength={300} />
        </div>
      ) : null}
    </FormularioAccion>
  );
}

export function Cancelacion({ id, quien, pagado }: { id: string; quien: "admin" | "familia"; pagado: number }) {
  return (
    <details className="tll-cancelar">
      <summary>Cancelar el trabajo</summary>
      {pagado > 0 ? <p className="aviso-alerta">Lo pagado, {formatMxn(pagado)}, vuelve como saldo a favor de la cuenta.</p> : <p className="muted">No hay pagos aplicados a este trabajo.</p>}
      <FormularioAccion accion={cancelarTrabajo.bind(null, id, quien)} boton="Confirmar cancelación" enviando="Cancelando…" variante="secundario" className="tll-peligro">
        <input type="hidden" name="clave" value={randomUUID()} />
        <div className="field">
          <label htmlFor="motivo-cancelacion">Motivo</label>
          <textarea id="motivo-cancelacion" name="motivo" rows={2} maxLength={300} />
        </div>
      </FormularioAccion>
    </details>
  );
}
