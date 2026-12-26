"use client";

// Simulador aislado del bot y de las reglas: familias y números ficticios,
// reloj controlable y el mismo motor. No escribe en la base ni usa la red.

import { startTransition, useActionState, useRef, type FormEvent } from "react";
import type { EstadoReglasFicticias, EstadoSimuladorBot } from "../acciones";
import { enmascarar } from "../telefono";
import { textoDeMotivo, textoVariable } from "../tipos";

type Props = {
  telefonos: { telefono: string; descripcion: string }[];
  relojInicial: string;
  conversar: (previo: EstadoSimuladorBot, form: FormData) => Promise<EstadoSimuladorBot>;
  reglas: (previo: EstadoReglasFicticias, form: FormData) => Promise<EstadoReglasFicticias>;
};

const hora = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function Simulador({ telefonos, relojInicial, conversar, reglas }: Props) {
  const inicial: EstadoSimuladorBot = { telefono: telefonos[0]?.telefono ?? "", reloj: relojInicial, familias: 6, conversacion: [], estado: { bajas: [], sesiones: {} } };
  const [estado, enviar, enviando] = useActionState(conversar, inicial);
  const [plan, planificar, planificando] = useActionState(reglas, {});
  const formulario = useRef<HTMLFormElement>(null);
  const ultimo = [...estado.conversacion].reverse().find((m) => m.de === "bot")?.mensaje;
  const opciones = ultimo?.tipo === "botones" ? ultimo.botones.map((b) => ({ id: b.id, titulo: b.titulo })) : ultimo?.tipo === "lista" ? ultimo.filas.map((f) => ({ id: f.id, titulo: f.titulo })) : [];

  function mandar(extra: Record<string, string>) {
    const datos = new FormData(formulario.current!);
    for (const [k, v] of Object.entries(extra)) datos.set(k, v);
    startTransition(() => enviar(datos));
    if (!extra.respuesta && !extra.adjunto && !extra.reiniciar) formulario.current!.querySelector<HTMLInputElement>("#sim-mensaje")!.value = "";
  }

  function alEnviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    mandar({});
  }

  function alPlanificar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    datos.set("reloj", (formulario.current!.querySelector<HTMLInputElement>("#sim-reloj")!).value);
    datos.set("familias", (formulario.current!.querySelector<HTMLInputElement>("#sim-familias")!).value);
    startTransition(() => planificar(datos));
  }

  return (
    <div className="wa-simulador">
      <section className="admin-card" aria-labelledby="sim-bot">
        <h2 id="sim-bot">Conversación con el bot</h2>
        <form ref={formulario} onSubmit={alEnviar} className="admin-form" aria-label="Mensaje simulado">
          <div className="wa-fila">
            <div className="field">
              <label htmlFor="sim-telefono">Escribe desde</label>
              <select id="sim-telefono" name="telefono" defaultValue={estado.telefono}>
                {telefonos.map((t) => (
                  <option key={t.telefono + t.descripcion} value={t.telefono}>
                    {enmascarar(t.telefono)} · {t.descripcion}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sim-reloj">Hora simulada (centro de México)</label>
              <input id="sim-reloj" name="reloj" type="datetime-local" defaultValue={estado.reloj} required />
            </div>
            <div className="field">
              <label htmlFor="sim-familias">Cuentas ficticias</label>
              <input id="sim-familias" name="familias" type="number" min={6} max={200} defaultValue={estado.familias} />
            </div>
          </div>
          <ol className="wa-chat" aria-label="Conversación" aria-live="polite">
            {estado.conversacion.length === 0 ? <li className="empty-note">Escribe «hola» o «menú» para empezar.</li> : null}
            {estado.conversacion.map((m, i) => (
              <li key={i} className={`wa-burbuja wa-${m.de}`}>
                <span className="wa-burbuja-texto">{m.texto}</span>
                {m.mensaje && m.mensaje.tipo !== "texto" ? (
                  <span className="wa-burbuja-opciones">{(m.mensaje.tipo === "botones" ? m.mensaje.botones : m.mensaje.filas).map((b) => b.titulo).join(" · ")}</span>
                ) : null}
                <span className="wa-burbuja-hora">
                  {hora.format(new Date(m.en))}
                  {m.accion ? ` · ${m.accion}` : ""}
                </span>
              </li>
            ))}
          </ol>
          {opciones.length > 0 ? (
            <div className="wa-opciones" role="group" aria-label="Opciones del último mensaje">
              {opciones.map((o) => (
                <button key={o.id} type="button" className="secondary-action admin-button" disabled={enviando} onClick={() => mandar({ respuesta: o.id, mensaje: o.titulo })}>
                  {o.titulo}
                </button>
              ))}
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="sim-mensaje">Mensaje</label>
            <input id="sim-mensaje" name="mensaje" maxLength={300} autoComplete="off" />
          </div>
          <div className="admin-form-actions">
            <button type="submit" className="primary-action admin-button" disabled={enviando}>
              {enviando ? "Enviando…" : "Enviar"}
            </button>
            <button type="button" className="secondary-action admin-button" disabled={enviando} onClick={() => mandar({ adjunto: "si", mensaje: "" })}>
              Enviar una foto
            </button>
            <button type="button" className="secondary-action admin-button" disabled={enviando} onClick={() => mandar({ reiniciar: "si" })}>
              Reiniciar
            </button>
            {estado.error ? (
              <p className="form-alert" role="alert">
                {estado.error}
              </p>
            ) : null}
          </div>
        </form>
      </section>

      <section className="admin-card" aria-labelledby="sim-reglas">
        <h2 id="sim-reglas">Reglas sobre las cuentas ficticias</h2>
        <p className="admin-fact">Evalúa las reglas no archivadas con la hora y la cantidad de cuentas indicadas.</p>
        <form onSubmit={alPlanificar} className="admin-form" aria-label="Evaluar reglas">
          <div className="field">
            <label htmlFor="sim-horas">Ventana (horas)</label>
            <input id="sim-horas" name="horas" type="number" min={1} max={720} defaultValue={24} />
          </div>
          <div className="admin-form-actions">
            <button type="submit" className="secondary-action admin-button" disabled={planificando}>
              {planificando ? "Evaluando…" : "Evaluar reglas"}
            </button>
            {plan.error ? <p className="form-alert">{plan.error}</p> : null}
          </div>
        </form>
        {plan.reglas ? (
          plan.reglas.length === 0 ? (
            <p className="empty-note">No hay reglas para evaluar.</p>
          ) : (
            <ul className="document-list" role="status">
              {plan.reglas.map((r) => (
                <li key={r.nombre} className="wa-plan">
                  <h3>
                    {r.nombre} <span className={`status-tag wa-regla-${r.estado}`}>{r.estado}</span>
                  </h3>
                  <p className="admin-fact">
                    {r.mensajes} mensajes a {r.familias} cuentas
                    {r.omisiones.length > 0 ? ` · omitidos: ${r.omisiones.map((o) => `${textoDeMotivo(o.motivo).toLowerCase()} (${o.total})`).join(", ")}` : ""}
                  </p>
                  {r.ejemplos.map((e, i) => (
                    <p key={i} className="admin-fact">
                      {e.familia}, {hora.format(new Date(e.cuando))}: {Object.entries(e.variables).map(([k, v]) => `${textoVariable[k] ?? k}: ${v}`).join(" · ")}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          )
        ) : null}
      </section>
    </div>
  );
}
