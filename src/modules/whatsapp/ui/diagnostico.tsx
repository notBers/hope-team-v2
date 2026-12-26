"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import type { EstadoDiagnostico } from "../acciones";
import type { Comprobacion } from "../meta";

const textoEstado = { ok: "Correcto", aviso: "Revisar", error: "Error", pendiente: "Pendiente" } as const;

function Lista({ titulo, items }: { titulo: string; items: Comprobacion[] }) {
  return (
    <div className="wa-diagnostico-grupo">
      <h3>{titulo}</h3>
      {items.length === 0 ? <p className="admin-fact">Sin comprobar: hace falta un token de acceso válido.</p> : null}
      <ul>
        {items.map((c) => (
          <li key={c.nombre}>
            <span className={`status-tag wa-diag-${c.estado}`}>{textoEstado[c.estado]}</span> <strong>{c.nombre}</strong>: {c.detalle}
          </li>
        ))}
      </ul>
    </div>
  );
}

type Props = {
  diagnosticar: () => Promise<EstadoDiagnostico>;
  probar: (previo: EstadoDiagnostico, form: FormData) => Promise<EstadoDiagnostico>;
};

export function PanelDiagnostico({ diagnosticar, probar }: Props) {
  const [d, ejecutar, ejecutando] = useActionState<EstadoDiagnostico, FormData>(() => diagnosticar(), {});
  const [p, prueba, probando] = useActionState<EstadoDiagnostico, FormData>(probar, {});

  function enviar(accion: (f: FormData) => void) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const datos = new FormData(e.currentTarget);
      startTransition(() => accion(datos));
    };
  }

  return (
    <>
      <section className="admin-card admin-card-wide" aria-labelledby="diag">
        <h2 id="diag">Diagnóstico de solo lectura</h2>
        <p className="admin-fact">Consulta a Meta el token, el remitente de prueba, la cuenta de WhatsApp Business, la suscripción del webhook y las plantillas. Solo hace lecturas; no muestra valores secretos.</p>
        <form onSubmit={enviar(ejecutar)} className="admin-form" aria-label="Ejecutar diagnóstico">
          <div className="admin-form-actions">
            <button type="submit" className="primary-action admin-button" disabled={ejecutando}>
              {ejecutando ? "Consultando…" : "Ejecutar diagnóstico"}
            </button>
          </div>
        </form>
        {d.diagnostico ? (
          <div className="wa-diagnostico" role="status">
            <Lista titulo="Acceso" items={d.diagnostico.acceso} />
            <Lista titulo="Caducidad" items={d.diagnostico.caducidad} />
            <Lista titulo="Permisos" items={d.diagnostico.permisos} />
            <Lista titulo="Remitente de prueba" items={d.diagnostico.remitente} />
            <Lista titulo="Webhook" items={d.diagnostico.webhook} />
            {d.diagnostico.plantillas.length > 0 ? (
              <div className="wa-diagnostico-grupo">
                <h3>Plantillas en Meta</h3>
                <ul>
                  {d.diagnostico.plantillas.map((x) => (
                    <li key={x.nombre + x.idioma}>
                      {x.nombre} · {x.idioma} · {x.categoria} · {x.estado}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="wa-diagnostico-grupo">
              <h3>Pruebas pendientes</h3>
              <ul>
                {d.diagnostico.pendientes.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
      </section>

      <section className="admin-card admin-card-wide" aria-labelledby="prueba">
        <h2 id="prueba">Prueba externa controlada</h2>
        <p className="admin-fact">
          Un único mensaje con la plantilla <code>hello_world</code> de Meta, sin datos personales, al primer número de <code>WA_TEST_RECIPIENT</code>. Se envía solo si todas las condiciones se cumplen; si no, se prepara el comando sin ejecutarlo.
        </p>
        <form onSubmit={enviar(prueba)} className="admin-form" aria-label="Prueba externa">
          <label className="choice">
            <input type="checkbox" name="confirmar" value="si" /> Confirmo que el destinatario es un número propio autorizado para pruebas
          </label>
          <div className="admin-form-actions">
            <button type="submit" className="secondary-action admin-button" disabled={probando}>
              {probando ? "Comprobando…" : "Comprobar y enviar si procede"}
            </button>
          </div>
        </form>
        {p.prueba ? (
          <div className="wa-diagnostico" role="status">
            <ul>
              {p.prueba.condiciones.map((c) => (
                <li key={c.nombre}>
                  <span className={`status-tag wa-diag-${c.cumple ? "ok" : "error"}`}>{c.cumple ? "Cumple" : "Falta"}</span> {c.nombre}
                </li>
              ))}
            </ul>
            <p className="admin-fact">{p.prueba.nota}</p>
            {p.prueba.resultado ? <p className="admin-fact">Resultado: {p.prueba.resultado.resultado}</p> : null}
            <pre className="wa-comando">{p.prueba.comando}</pre>
          </div>
        ) : null}
      </section>
    </>
  );
}
