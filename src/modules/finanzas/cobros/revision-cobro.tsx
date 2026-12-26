"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { formatMxn } from "../../../shared/format-mxn";
import { AvisoCoincidencias } from "./aviso-coincidencias";
import type { EstadoCobro } from "./acciones-cobro";
import type { VistaCobro } from "./datos";
import { textoMotivoCambio } from "./propuestas";
import { agruparDestinos, conceptoDestino, conReintento, centavosDeTexto, nombreDestino, textoImporte, type Destino } from "./reparto";
import { textoOrigenCargo } from "./saldos";

type Modo = "comprobante" | "oficina" | "credito";

type Props = {
  modo: Modo;
  vista: VistaCobro;
  accion: (previo: EstadoCobro, form: FormData) => Promise<EstadoCobro>;
  cuentas: { id: string; nombre: string; tipo: string }[];
  hoy: string;
  clave: string;
  // Solo al crear (pago de oficina o aplicar saldo): la base lo valida.
  areaId?: string;
};

const textoEstado: Record<NonNullable<Destino["estado"]>, string> = {
  vigente: "",
  pagado: "Ya está pagado",
  anulado: "Se anuló",
  sin_vinculo: "Ya no pertenece a esta cuenta",
  reserva_vencida: "La reserva del pedido venció",
};

// Revisión en una sola pantalla (T027, PR B): lo que pidió la familia, lo que
// falta hoy de cada cargo y lo que se aprueba. Nada cambia solo: cada ajuste lo
// hace quien revisa, y la explicación a la familia es obligatoria si lo
// aprobado difiere de lo pedido.
export function RevisionCobro({ modo, vista, accion, cuentas, hoy, clave, areaId }: Props) {
  const [accionSegura] = useState(() => conReintento<EstadoCobro>(accion, { error: "No pudimos confirmar si se guardó. Revisa tu conexión y vuelve a pulsar el botón: no se registrará dos veces.", reintentable: true }));
  const [estado, ejecutar, pendiente] = useActionState<EstadoCobro, FormData>(accionSegura, {});
  const router = useRouter();
  const id = useId();
  const formulario = useRef<HTMLFormElement>(null);
  const propuesta = vista.propuesta;
  const declarado = vista.pago?.declarado_centavos ?? 0;

  const [recibido, setRecibido] = useState(modo === "comprobante" && declarado > 0 ? textoImporte(declarado) : "");
  const [importes, setImportes] = useState<Record<string, string>>(() =>
    Object.fromEntries(vista.cargos.filter((c) => c.propuesto_centavos).map((c) => [c.cargo_id, textoImporte(c.propuesto_centavos!)])),
  );
  const [credito, setCredito] = useState(propuesta && propuesta.credito_centavos > 0 ? textoImporte(propuesta.credito_centavos) : "");
  const [despues, setDespues] = useState(false);
  const [medio, setMedio] = useState<"efectivo" | "transferencia">(vista.pago?.medio ?? "efectivo");
  // El medio decide el tipo de cuenta: efectivo entra en caja, transferencia en banco.
  const cuentasMedio = cuentas.filter((c) => c.tipo === (medio === "efectivo" ? "caja" : "banco"));

  // Tras un cambio (HTM02) se vuelve a leer la cuenta; lo escrito se conserva.
  useEffect(() => {
    if (estado.cambios?.length) router.refresh();
    if (estado.campo) {
      const campo = formulario.current?.elements.namedItem(estado.campo);
      if (campo instanceof HTMLElement) campo.focus();
    }
  }, [estado, router]);

  const total = modo === "credito" ? vista.credito_centavos : (centavosDeTexto(recibido) ?? 0);
  const creditoCentavos = modo === "credito" ? 0 : (centavosDeTexto(credito) ?? 0);
  const filas = agruparDestinos(vista.cargos.filter((c) => c.estado === "vigente" || c.cargo_id in importes || c.propuesto_centavos)).flatMap((g) => g.destinos);
  const lineas = Object.entries(importes)
    .map(([cargo_id, t]) => {
      const c = vista.cargos.find((x) => x.cargo_id === cargo_id)!;
      return { cargo_id, importe_centavos: centavosDeTexto(t) ?? 0, pendiente_centavos: c.pendiente_centavos, en_revision_otros_centavos: c.en_revision_otros_centavos ?? 0 };
    })
    .filter((l) => l.importe_centavos > 0);
  const aplicado = lineas.reduce((s, l) => s + l.importe_centavos, 0);
  const asignado = aplicado + creditoCentavos;
  const errores = filas.flatMap((c) => {
    const t = importes[c.cargo_id];
    if (t === undefined || t.trim() === "") return [];
    const v = centavosDeTexto(t);
    if (v === null) return [c.cargo_id];
    if (v > 0 && (c.estado !== "vigente" || v > c.pendiente_centavos)) return [c.cargo_id];
    return [];
  });
  const cuadra = total > 0 && asignado === total;
  // ¿Lo aprobado difiere de lo pedido? Entonces la familia recibe una explicación.
  const pedido = new Map(vista.cargos.filter((c) => c.propuesto_centavos).map((c) => [c.cargo_id, c.propuesto_centavos!]));
  const difiere =
    modo === "comprobante" &&
    (total !== declarado ||
      (propuesta !== null &&
        propuesta.modo !== "ayuda" &&
        (creditoCentavos !== propuesta.credito_centavos ||
          lineas.length !== pedido.size ||
          lineas.some((l) => pedido.get(l.cargo_id) !== l.importe_centavos))));
  const listo = cuadra && errores.length === 0 && (modo !== "credito" || lineas.length > 0);

  function cambiar(cargo: string, valor: string | null) {
    setImportes((previo) => {
      const nuevo = { ...previo };
      if (valor === null) delete nuevo[cargo];
      else nuevo[cargo] = valor;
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
      <section className="admin-card revision-hecha" role="status" aria-labelledby={`${id}-ok`}>
        <h2 id={`${id}-ok`}>{estado.ok}</h2>
        {estado.resultado?.recibo_numero ? <p>Recibo {String(estado.resultado.recibo_numero).padStart(6, "0")}.</p> : null}
        {estado.resultado?.asiento_pendiente ? <p>El ingreso quedó pendiente de registrar en Caja y bancos.</p> : null}
        <p className="revision-siguiente">
          {estado.siguiente ? (
            <Link className="primary-action admin-button" href={`/admin/pagos/${estado.siguiente}`}>
              Abrir el siguiente por revisar
            </Link>
          ) : null}
          <Link className={estado.siguiente ? "secondary-action admin-button" : "primary-action admin-button"} href="/admin/pagos">
            Volver a Pagos
          </Link>
        </p>
      </section>
    );
  }

  const boton =
    modo === "credito"
      ? aplicado > 0 ? `Aplicar ${formatMxn(aplicado)} de saldo` : "Aplicar saldo"
      : modo === "oficina"
        ? total > 0 ? `Registrar y aplicar ${formatMxn(total)}` : "Registrar pago"
        : `Validar y aplicar ${formatMxn(total)}`;
  const consecuencia =
    modo === "credito"
      ? `Se aplicarán ${formatMxn(aplicado)} del saldo a favor a ${lineas.length} ${lineas.length === 1 ? "cargo" : "cargos"}. No se crea ingreso ni recibo.`
      : `Se emitirá un recibo, ${lineas.length === 0 ? `los ${formatMxn(creditoCentavos)} quedarán a favor` : `se aplicará a ${lineas.length} ${lineas.length === 1 ? "cargo" : "cargos"}${creditoCentavos > 0 ? ` y quedarán ${formatMxn(creditoCentavos)} a favor` : ""}`}${despues ? "; el ingreso quedará pendiente en Caja y bancos." : " y se registrará un solo ingreso."}`;

  return (
    <form ref={formulario} onSubmit={enviar} className="admin-form revision-cobro" aria-label={modo === "comprobante" ? "Revisar comprobante" : modo === "oficina" ? "Registrar pago" : "Aplicar saldo a favor"} noValidate>
      <input type="hidden" name="clave" value={clave} />
      {areaId ? <input type="hidden" name="p_area" value={areaId} /> : null}
      <input type="hidden" name="recibido" value={total} />
      <input type="hidden" name="disponible" value={vista.credito_centavos} />
      <input type="hidden" name="credito" value={creditoCentavos} />
      <input type="hidden" name="lineas" value={JSON.stringify(lineas)} />

      {estado.cambios?.length ? (
        <div className="form-alert revision-cambio" role="alert">
          <p>
            <strong>Algo cambió mientras revisabas. No se guardó nada.</strong>
          </p>
          <ul>
            {estado.cambios.map((c, i) => {
              const d = vista.cargos.find((x) => x.cargo_id === c.cargo_id);
              return (
                <li key={i}>
                  {d ? `${nombreDestino(d)}: ` : ""}
                  {textoMotivoCambio[c.motivo]}
                  {c.antes?.pendiente_centavos !== undefined && c.ahora.pendiente_centavos !== undefined
                    ? ` (faltaban ${formatMxn(c.antes.pendiente_centavos)}, ahora faltan ${formatMxn(c.ahora.pendiente_centavos)})`
                    : c.antes?.disponible_centavos !== undefined && c.ahora.disponible_centavos !== undefined
                      ? ` (había ${formatMxn(c.antes.disponible_centavos)}, ahora hay ${formatMxn(c.ahora.disponible_centavos)})`
                      : ""}
                  .
                </li>
              );
            })}
          </ul>
          <p>La tabla ya muestra los valores de ahora. Lo que escribiste se conserva: ajústalo y confirma otra vez.</p>
        </div>
      ) : null}

      {modo === "credito" ? (
        <p className="revision-dato">
          Saldo a favor disponible: <strong>{formatMxn(vista.credito_centavos)}</strong>
        </p>
      ) : (
        <div className="field revision-recibido">
          <label htmlFor={`${id}-recibido`}>{modo === "comprobante" ? "Importe que llegó al banco" : "Importe recibido"}</label>
          <input id={`${id}-recibido`} name="recibido_texto" inputMode="decimal" autoComplete="off" value={recibido} onChange={(e) => setRecibido(e.target.value)} />
          {modo === "comprobante" && total > 0 && total !== declarado ? (
            <span className="field-error">
              {total < declarado ? `Llegaron ${formatMxn(declarado - total)} menos` : `Llegaron ${formatMxn(total - declarado)} más`} de lo declarado ({formatMxn(declarado)}).
            </span>
          ) : null}
        </div>
      )}

      {modo === "oficina" ? (
        <div className="field-pair">
          <div className="field">
            <label htmlFor={`${id}-medio`}>Cómo pagó</label>
            <select id={`${id}-medio`} name="medio" value={medio} onChange={(e) => setMedio(e.target.value as "efectivo" | "transferencia")}>
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-fecha`}>Fecha del pago</label>
            <input id={`${id}-fecha`} name="fecha" type="date" max={hoy} defaultValue={hoy} required />
          </div>
        </div>
      ) : null}
      {modo === "oficina" ? (
        <div className="field">
          <label htmlFor={`${id}-referencia`}>
            Referencia <span className="opcional">(opcional)</span>
          </label>
          <input id={`${id}-referencia`} name="referencia" maxLength={80} autoComplete="off" />
        </div>
      ) : null}

      {modo === "comprobante" && propuesta?.modo === "ayuda" ? (
        <p className="revision-dato">
          {filas.length > 0
            ? "La cuenta pidió ayuda para repartir este pago. Elige los cargos y explícale el resultado."
            : "La cuenta pidió ayuda para repartir este pago, pero no tiene cargos pendientes: puede quedar como saldo a favor."}
        </p>
      ) : null}
      {modo === "comprobante" && propuesta?.modo === "anticipo" ? <p className="revision-dato">La cuenta pidió dejarlo todo como saldo a favor.</p> : null}
      {modo === "comprobante" && !propuesta ? <p className="revision-dato">La cuenta no indicó qué paga con este comprobante. Elige tú los cargos.</p> : null}

      <div className={`revision-tabla${modo === "comprobante" ? " con-pedido" : ""}`} role="table" aria-label="Reparto del pago">
        <div className="revision-fila revision-cabecera" role="row">
          <span role="columnheader">Destino</span>
          {modo === "comprobante" ? <span role="columnheader">Pidió</span> : null}
          <span role="columnheader">Falta hoy</span>
          <span role="columnheader">Aprobar</span>
          <span role="columnheader">Quedará</span>
        </div>
        {filas.length === 0 ? (
          <p className="empty-note">Esta cuenta no tiene cargos pendientes en esta área.</p>
        ) : (
          filas.map((c) => {
            const t = importes[c.cargo_id] ?? "";
            const v = centavosDeTexto(t);
            const marcado = c.cargo_id in importes;
            const cerrado = c.estado !== "vigente";
            const excede = v !== null && !cerrado && v > c.pendiente_centavos;
            const error = t.trim() !== "" && v === null ? "Importe no válido." : cerrado && (v ?? 0) > 0 ? textoEstado[c.estado!] : excede ? `Solo faltan ${formatMxn(c.pendiente_centavos)}.` : null;
            const campo = `${id}-l-${c.cargo_id}`;
            const cambiado = c.pendiente_al_enviar_centavos != null && c.pendiente_al_enviar_centavos !== c.pendiente_centavos;
            return (
              <div key={c.cargo_id} className={`revision-fila${error ? " con-error" : ""}`} role="row">
                <span role="cell" className="revision-destino">
                  <label htmlFor={campo}>
                    {c.origen === "academia" ? (c.alumno ?? "Cargo") : textoOrigenCargo[c.origen]}
                    <span className="revision-concepto"> · {c.origen === "tienda" ? c.concepto.replace(/^Tienda · /, "") : conceptoDestino(c)}</span>
                  </label>
                  {cambiado ? (
                    <span className="field-help">
                      Al enviar faltaban {formatMxn(c.pendiente_al_enviar_centavos!)}
                    </span>
                  ) : null}
                  {c.en_revision_otros_centavos ? <span className="field-help">Otro comprobante propone {formatMxn(c.en_revision_otros_centavos)}</span> : null}
                </span>
                {modo === "comprobante" ? (
                  <span role="cell" data-etiqueta="Pidió">
                    {c.propuesto_centavos ? formatMxn(c.propuesto_centavos) : "—"}
                  </span>
                ) : null}
                <span role="cell" data-etiqueta="Falta hoy">
                  {cerrado ? "—" : formatMxn(c.pendiente_centavos)}
                </span>
                <span role="cell" data-etiqueta="Aprobar" className="revision-aprobar">
                  <input
                    id={campo}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0.00"
                    value={t}
                    disabled={cerrado && !marcado}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${campo}-e` : undefined}
                    onChange={(e) => cambiar(c.cargo_id, e.target.value)}
                  />
                  {error ? (
                    <span id={`${campo}-e`} className="field-error">
                      {error}{" "}
                      {cerrado ? (
                        <button type="button" className="secondary-action admin-button boton-chico" onClick={() => cambiar(c.cargo_id, null)}>
                          Quitar
                        </button>
                      ) : excede ? (
                        <button type="button" className="secondary-action admin-button boton-chico" onClick={() => cambiar(c.cargo_id, textoImporte(c.pendiente_centavos))}>
                          Ajustar a {formatMxn(c.pendiente_centavos)}
                        </button>
                      ) : null}
                    </span>
                  ) : !cerrado && total > asignado && (v ?? 0) < c.pendiente_centavos ? (
                    <button
                      type="button"
                      className="secondary-action admin-button boton-chico"
                      aria-label={`Completar ${nombreDestino(c)}`}
                      onClick={() => cambiar(c.cargo_id, textoImporte(Math.min(c.pendiente_centavos, (v ?? 0) + total - asignado)))}
                    >
                      Completar
                    </button>
                  ) : null}
                </span>
                <span role="cell" data-etiqueta="Quedará">
                  {cerrado ? "—" : formatMxn(Math.max(c.pendiente_centavos - (v ?? 0), 0))}
                </span>
              </div>
            );
          })
        )}
        {modo !== "credito" ? (
          <div className="revision-fila" role="row">
            <span role="cell" className="revision-destino">
              <label htmlFor={`${id}-credito`}>Saldo a favor</label>
            </span>
            {modo === "comprobante" ? (
              <span role="cell" data-etiqueta="Pidió">
                {propuesta && propuesta.credito_centavos > 0 ? formatMxn(propuesta.credito_centavos) : "—"}
              </span>
            ) : null}
            <span role="cell" data-etiqueta="Falta hoy" aria-hidden="true" />
            <span role="cell" data-etiqueta="Aprobar" className="revision-aprobar">
              <input id={`${id}-credito`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={credito} onChange={(e) => setCredito(e.target.value)} />
            </span>
            <span role="cell" aria-hidden="true" />
          </div>
        ) : null}
        <div className="revision-fila revision-total" role="row">
          <span role="cell">Total</span>
          {modo === "comprobante" ? (
            <span role="cell" data-etiqueta="Pidió">
              {formatMxn(declarado)}
            </span>
          ) : null}
          <span role="cell" aria-hidden="true" />
          <span role="cell" data-etiqueta="Apruebas">
            {formatMxn(asignado)}
          </span>
          <span role="cell" aria-hidden="true" />
        </div>
      </div>

      <div className={`reparto-barra ${cuadra && errores.length === 0 ? "cuadra" : "aviso"}`} role="status" aria-live="polite">
        {errores.length > 0
          ? `Corrige ${errores.length === 1 ? "el importe marcado" : `los ${errores.length} importes marcados`} en rojo antes de confirmar.`
          : total === 0
          ? modo === "credito"
            ? "Esta cuenta no tiene saldo a favor."
            : "Escribe el importe recibido."
          : asignado < total
            ? (
                <>
                  Faltan por repartir {formatMxn(total - asignado)} de {formatMxn(total)}.{" "}
                  {modo !== "credito" ? (
                    <button type="button" className="secondary-action admin-button boton-chico" onClick={() => setCredito(textoImporte(creditoCentavos + total - asignado))}>
                      Pasar {formatMxn(total - asignado)} a saldo a favor
                    </button>
                  ) : null}
                </>
              )
            : asignado > total
              ? `Repartiste ${formatMxn(asignado - total)} más de lo ${modo === "credito" ? "disponible" : "recibido"}.`
              : modo === "comprobante" && !difiere && propuesta && propuesta.modo !== "ayuda"
                ? "Coincide con lo que pidió la cuenta y con lo recibido."
                : `Repartes los ${formatMxn(total)}${modo === "credito" ? " de saldo" : " recibidos"}.`}
      </div>

      {vista.coincidencias.length > 0 || estado.coincidencias ? <AvisoCoincidencias id={id} coincidencias={estado.coincidencias ?? vista.coincidencias} /> : null}

      {difiere || modo === "oficina" || propuesta?.modo === "ayuda" ? (
        <div className="field">
          <label htmlFor={`${id}-explicacion`}>
            {!difiere ? (
              <>
                Mensaje para la cuenta <span className="opcional">(opcional)</span>
              </>
            ) : (
              <>
                Explica el cambio a la cuenta <span className="obligatorio">(obligatorio: lo aprobado es distinto de lo pedido)</span>
              </>
            )}
          </label>
          <textarea id={`${id}-explicacion`} name="explicacion" rows={3} maxLength={300} required={difiere} />
        </div>
      ) : null}

      {modo !== "credito" ? (
        <div className="field-pair">
          <div className="field">
            <label htmlFor={`${id}-cuenta`}>Cuenta donde entró</label>
            <select key={medio} id={`${id}-cuenta`} name="cuenta" defaultValue={cuentasMedio.length === 1 ? cuentasMedio[0].id : ""} disabled={despues}>
              <option value="" disabled>
                Elige la cuenta
              </option>
              {cuentasMedio.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-ingreso`}>Fecha de ingreso</label>
            <input id={`${id}-ingreso`} name="fecha_ingreso" type="date" max={hoy} defaultValue={vista.pago?.fecha_pago ?? hoy} disabled={despues} />
          </div>
        </div>
      ) : null}

      <details className="revision-mas">
        <summary>Más opciones</summary>
        <div className="field">
          <label htmlFor={`${id}-nota`}>
            Nota interna <span className="opcional">(no la ve quien paga)</span>
          </label>
          <textarea id={`${id}-nota`} name="nota" rows={2} maxLength={300} />
        </div>
        {modo !== "credito" && vista.asiento_pendiente_permitido ? (
          <>
            <label className="reparto-marca">
              <input type="checkbox" name="registrar_despues" value="si" checked={despues} onChange={(e) => setDespues(e.target.checked)} />
              <span>Registrar el ingreso en Caja y bancos después</span>
            </label>
            {despues ? (
              <div className="field">
                <label htmlFor={`${id}-sin-asiento`}>Por qué se registra después</label>
                <textarea id={`${id}-sin-asiento`} name="motivo_sin_asiento" rows={2} maxLength={300} required />
              </div>
            ) : null}
          </>
        ) : null}
      </details>

      <div className="admin-form-actions revision-acciones">
        <button type="submit" className="primary-action admin-button" disabled={pendiente || !listo}>
          {pendiente ? "Guardando…" : boton}
        </button>
        {listo ? <p className="field-help">{consecuencia}</p> : null}
        {estado.error && !estado.cambios?.length ? (
          <p className="form-alert" role="alert">
            {estado.error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
