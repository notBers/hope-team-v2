"use client";

import { startTransition, useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { formatMxn } from "../../../shared/format-mxn";
import { enviarPago, type EstadoCobro } from "./acciones-cobro";
import type { ModoPropuesta } from "./propuestas";
import { agruparDestinos, conceptoDestino, conReintento, centavosDeTexto, cuadrar, nombreDestino, resumenEnvio, textoImporte, type Destino } from "./reparto";
import { maximoReferencia } from "./validacion";

const enviarSeguro = conReintento<EstadoCobro>(enviarPago, { error: "No pudimos confirmar si se guardó. Revisa tu conexión y vuelve a pulsar el botón: no se registrará dos veces.", reintentable: true });

type Props = {
  familiaId: string;
  areaId: string;
  destinos: Destino[];
  hoy: string;
  clave: string;
  tiposAceptados: string;
  marcados?: string[];
  sustituye?: { id: string; centavos: number; fecha: string; referencia: string | null } | null;
};

const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

// Envío del comprobante con su reparto (T027, PR B). Nada se asigna solo: la
// barra dice cuánto falta o sobra y la familia decide.
export function FormularioEnvio({ familiaId, areaId, destinos, hoy, clave, tiposAceptados, marcados = [], sustituye = null }: Props) {
  const [estado, ejecutar, pendiente] = useActionState<EstadoCobro, FormData>(enviarSeguro, {});
  const formulario = useRef<HTMLFormElement>(null);
  const [total, setTotal] = useState(sustituye ? textoImporte(sustituye.centavos) : "");
  const [modo, setModo] = useState<ModoPropuesta | "">(marcados.length > 0 ? "cargos" : "");
  const [importes, setImportes] = useState<Record<string, string>>(() =>
    Object.fromEntries(destinos.filter((d) => marcados.includes(d.cargo_id)).map((d) => [d.cargo_id, textoImporte(d.pendiente_centavos)])),
  );
  const [credito, setCredito] = useState(0);
  const [archivo, setArchivo] = useState("");

  const totalCentavos = centavosDeTexto(total) ?? 0;
  const lineas = useMemo(
    () => Object.entries(importes).map(([cargo_id, t]) => ({ cargo_id, importe_centavos: centavosDeTexto(t) ?? 0 })),
    [importes],
  );
  const invalidos = Object.entries(importes).filter(([id, t]) => {
    const c = centavosDeTexto(t);
    const d = destinos.find((x) => x.cargo_id === id);
    return c === null || c === 0 || (d !== undefined && c > d.pendiente_centavos);
  });
  const cuadre = cuadrar(totalCentavos, lineas.map((l) => l.importe_centavos), credito);
  const deudaTotal = destinos.reduce((s, d) => s + d.pendiente_centavos, 0);
  const aplicar = lineas.reduce((s, l) => s + l.importe_centavos, 0);
  const listo =
    totalCentavos > 0 && modo !== "" && (modo !== "cargos" || (lineas.length > 0 && invalidos.length === 0 && cuadre.sobra === 0 && cuadre.falta === 0));

  const falta =
    totalCentavos === 0
      ? "Escribe el importe que transferiste."
      : modo === ""
        ? "Elige qué pagas con esta transferencia."
        : lineas.length === 0
          ? "Marca al menos un cargo."
          : invalidos.length > 0
            ? "Corrige los importes marcados en rojo."
            : cuadre.sobra > 0
              ? `Decide qué hacer con los ${formatMxn(cuadre.sobra)} que sobran.`
              : `Los importes suman ${formatMxn(cuadre.falta)} más de lo transferido: bájalos.`;

  useEffect(() => {
    if (estado.campo) {
      const campo = formulario.current?.elements.namedItem(estado.campo);
      if (campo instanceof HTMLElement) campo.focus();
    }
  }, [estado]);

  // Si cambia lo repartido, el saldo a favor elegido deja de valer.
  function cambiarImporte(id: string, valor: string | null) {
    setCredito(0);
    setImportes((previo) => {
      const nuevo = { ...previo };
      if (valor === null) delete nuevo[id];
      else nuevo[id] = valor;
      return nuevo;
    });
  }

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (pendiente) return;
    const datos = new FormData(evento.currentTarget);
    startTransition(() => ejecutar(datos));
  }

  if (estado.ok) {
    return (
      <section className="admin-card admin-block" role="status" aria-labelledby="envio-ok">
        <h2 id="envio-ok">Listo</h2>
        <p>{estado.ok}</p>
        <p className="envio-listo-accion">
          <a className="primary-action admin-button" href="/portal/pagos">
            Volver a Pagos
          </a>
        </p>
      </section>
    );
  }

  const grupos = agruparDestinos(destinos);

  return (
    <form ref={formulario} onSubmit={enviar} className="admin-form envio-pago" aria-label="Enviar comprobante" noValidate>
      <input type="hidden" name="clave" value={clave} />
      <input type="hidden" name="familia" value={familiaId} />
      <input type="hidden" name="p_area" value={areaId} />
      <input type="hidden" name="lineas" value={JSON.stringify(modo === "cargos" ? lineas : [])} />
      <input type="hidden" name="credito" value={modo === "cargos" ? credito : 0} />
      {sustituye ? <input type="hidden" name="sustituye" value={sustituye.id} /> : null}

      <fieldset className="admin-card admin-block">
        <legend className="paso">1. Tu transferencia</legend>
        <div className="field-pair">
          <div className="field">
            <label htmlFor="envio-importe">Importe transferido</label>
            <input id="envio-importe" name="importe" inputMode="decimal" autoComplete="off" required value={total} onChange={(e) => { setTotal(e.target.value); setCredito(0); }} />
          </div>
          <div className="field">
            <label htmlFor="envio-fecha">Fecha de la transferencia</label>
            <input id="envio-fecha" name="fecha" type="date" required max={hoy} defaultValue={sustituye?.fecha ?? hoy} />
          </div>
        </div>
        <div className="field">
          <span className="field-label" id="envio-archivo-titulo">Foto o PDF del comprobante</span>
          {/* El selector nativo corta el nombre en pantallas estrechas y su texto
              depende del idioma del navegador: se muestra un botón propio y el
              nombre elegido debajo. El campo real sigue siendo accesible. */}
          <div className="selector-archivo">
            <input
              id="envio-archivo"
              name="archivo"
              type="file"
              accept={tiposAceptados}
              required
              className="archivo-oculto"
              aria-labelledby="envio-archivo-titulo"
              aria-describedby="envio-archivo-nombre envio-archivo-ayuda"
              onChange={(e) => setArchivo(e.target.files?.[0]?.name ?? "")}
            />
            <label htmlFor="envio-archivo" className="secondary-action admin-button boton-chico">
              {archivo ? "Cambiar archivo" : "Elegir archivo"}
            </label>
            <span id="envio-archivo-nombre" className="archivo-nombre">
              {archivo || "Ningún archivo elegido"}
            </span>
          </div>
          <p id="envio-archivo-ayuda" className="field-help">Sube una foto o PDF de la transferencia (JPG, PNG o PDF de hasta 4 MB). Solo tu cuenta y la administración lo verán.</p>
        </div>
        <div className="field">
          <label htmlFor="envio-referencia">
            Número de transacción <span className="opcional">(opcional)</span>
          </label>
          <input id="envio-referencia" name="referencia" maxLength={maximoReferencia} autoComplete="off" defaultValue={sustituye?.referencia ?? ""} />
        </div>
      </fieldset>

      <fieldset className="admin-card admin-block opciones-modo">
        <legend className="paso">2. ¿Qué pagas con {totalCentavos > 0 ? `estos ${formatMxn(totalCentavos)}` : "esta transferencia"}?</legend>
        {(
          [
            ["cargos", "Elijo qué pago", "Marca los cargos. Puedes pagar una parte."],
            ["anticipo", "Déjalo como saldo a favor", "Se usará en tus próximos cargos. Tus deudas de hoy siguen pendientes."],
            ["ayuda", "No sé cómo repartirlo", "La administración lo reparte y te explica cómo quedó."],
          ] as const
        ).map(([valor, titulo, ayuda]) => (
          <label key={valor} className={`opcion-tarjeta${modo === valor ? " elegida" : ""}`}>
            <input type="radio" name="modo" value={valor} checked={modo === valor} onChange={() => setModo(valor)} disabled={valor === "cargos" && destinos.length === 0} />
            <span>
              <strong>{titulo}</strong>
              <span className="field-help">{valor === "cargos" && destinos.length === 0 ? "No tienes cargos pendientes ahora." : ayuda}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {modo === "cargos" ? (
        <fieldset className="admin-card admin-block">
          <legend className="paso">3. Reparte el pago</legend>
          {grupos.map((g) => (
            <div key={g.clave} className="reparto-grupo">
              <h3>{g.titulo}</h3>
              <ul className="reparto-lista">
                {g.destinos.map((d) => {
                  const marcado = d.cargo_id in importes;
                  const valor = importes[d.cargo_id] ?? "";
                  const c = centavosDeTexto(valor);
                  const id = `linea-${d.cargo_id}`;
                  const error = !marcado ? null : c === null || c === 0 ? "Escribe un importe mayor que cero." : c > d.pendiente_centavos ? `Solo faltan ${formatMxn(d.pendiente_centavos)}.` : null;
                  return (
                    <li key={d.cargo_id} className="reparto-item">
                      <label className="reparto-marca">
                        <input type="checkbox" checked={marcado} onChange={(e) => cambiarImporte(d.cargo_id, e.target.checked ? textoImporte(d.pendiente_centavos) : null)} />
                        <span>
                          <strong>{d.origen === "tienda" ? d.concepto.replace(/^Tienda · /, "") : conceptoDestino(d)}</strong>{" "}
                          <span className="field-help reparto-detalle">
                            {d.origen === "tienda" && d.reserva_vence_en ? `reservado hasta ${dia(d.reserva_vence_en.slice(0, 10))}` : `vence ${dia(d.vence_el)}`} · faltan {formatMxn(d.pendiente_centavos)}
                            {d.en_revision_propio_centavos ? ` · ya enviaste ${formatMxn(d.en_revision_propio_centavos)} en otro comprobante` : ""}
                          </span>
                        </span>
                      </label>
                      {marcado ? (
                        <div className="reparto-importe">
                          <label htmlFor={id}>Pagar</label>
                          <input id={id} inputMode="decimal" autoComplete="off" value={valor} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} onChange={(e) => cambiarImporte(d.cargo_id, e.target.value)} />
                          {error ? (
                            <span id={`${id}-error`} className="field-error">{error}</span>
                          ) : c !== null && c < d.pendiente_centavos ? (
                            <span className="field-help">
                              quedarán {formatMxn(d.pendiente_centavos - c)}{" "}
                              <button type="button" className="secondary-action admin-button boton-chico" onClick={() => cambiarImporte(d.cargo_id, textoImporte(d.pendiente_centavos))}>
                                Pagar todo
                              </button>
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div className={`reparto-barra ${cuadre.sobra === 0 && cuadre.falta === 0 && totalCentavos > 0 ? "cuadra" : "aviso"}`} role="status" aria-live="polite">
            {totalCentavos === 0 ? (
              "Escribe arriba el importe transferido."
            ) : cuadre.falta > 0 ? (
              <>Repartiste {formatMxn(cuadre.asignado)}, más de los {formatMxn(totalCentavos)} transferidos. Baja {formatMxn(cuadre.falta)}.</>
            ) : cuadre.sobra > 0 ? (
              <>
                Repartiste {formatMxn(cuadre.asignado)} de {formatMxn(totalCentavos)}. <strong>Sobran {formatMxn(cuadre.sobra)}.</strong>{" "}
                <button type="button" className="secondary-action admin-button boton-chico" onClick={() => setCredito(credito + cuadre.sobra)}>
                  Dejar {formatMxn(cuadre.sobra)} a favor
                </button>
              </>
            ) : (
              <>Repartiste los {formatMxn(totalCentavos)}{credito > 0 ? `, con ${formatMxn(credito)} a favor` : ""}.</>
            )}
          </div>
        </fieldset>
      ) : null}

      <section className="admin-card admin-block" aria-labelledby="envio-resumen">
        <h2 id="envio-resumen" className="paso">Revisa y envía</h2>
        {listo ? (
          <>
            <p>{resumenEnvio({ total: totalCentavos, modo: modo as ModoPropuesta, aplicar, credito, deudaRestante: deudaTotal - aplicar })}</p>
            {modo === "cargos" ? (
              <ul className="resumen-lista">
                {lineas.map((l) => {
                  const d = destinos.find((x) => x.cargo_id === l.cargo_id)!;
                  return <li key={l.cargo_id}>{nombreDestino(d)}: {formatMxn(l.importe_centavos)}</li>;
                })}
                {credito > 0 ? <li>Saldo a favor: {formatMxn(credito)}</li> : null}
              </ul>
            ) : null}
          </>
        ) : (
          <p className="envio-falta">{falta}</p>
        )}
        {estado.cambios && estado.cambios.length > 0 ? (
          <div className="form-alert" role="alert">
            <p>Algunos cargos cambiaron mientras completabas el formulario. No se envió nada. Revisa los importes y vuelve a enviar.</p>
          </div>
        ) : null}
        <div className="admin-form-actions">
          <button type="submit" className="primary-action admin-button" disabled={pendiente || !listo}>
            {pendiente ? "Enviando…" : "Enviar comprobante"}
          </button>
          {estado.error && !estado.cambios?.length ? (
            <p className="form-alert" role="alert">{estado.error}</p>
          ) : null}
        </div>
      </section>
    </form>
  );
}
