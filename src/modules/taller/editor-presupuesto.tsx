"use client";

import { startTransition, useActionState, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { formatMxn } from "../../shared/format-mxn";
import type { EstadoFormulario } from "../academia/admin/acciones";
import { buscarRefacciones, guardarPresupuesto } from "./acciones";
import { leerPesos, textoPesos, textoTipoLinea, type Concepto } from "./estados";
import type { Refaccion, TipoLinea } from "./tipos";

type Fila = { k: number; tipo: TipoLinea; descripcion: string; variante_id: string | null; cantidad: string; precio: string; disponible?: number };

type Props = {
  voucherId: string;
  version: number;
  clave: string;
  diagnostico: string;
  nota: string;
  lineas: Concepto[];
  // Ya hay un cargo aprobado: enviar propone un cambio.
  esCambio: boolean;
};

const fila = (c: Concepto, k: number): Fila => ({ k, tipo: c.tipo, descripcion: c.descripcion, variante_id: c.variante_id, cantidad: String(c.cantidad), precio: textoPesos(c.precio_centavos) });

const numero = (texto: string) => (/^\d{1,3}$/.test(texto) ? Number(texto) : null);

// Diagnóstico y conceptos. El total se ve al momento en centavos enteros; el que
// vale es el que calcula la base al guardar.
export function EditorPresupuesto({ voucherId, version, clave, diagnostico, nota, lineas, esCambio }: Props) {
  const id = useId();
  const [filas, setFilas] = useState<Fila[]>(() => lineas.map(fila));
  const siguiente = useRef(lineas.length);
  const [estado, ejecutar, pendiente] = useActionState<EstadoFormulario, FormData>(guardarPresupuesto.bind(null, voucherId), {});
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<Refaccion[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);

  const total = filas.reduce((s, f) => s + (numero(f.cantidad) ?? 0) * (leerPesos(f.precio) ?? 0), 0);

  const agregar = (nueva: Omit<Fila, "k">) => setFilas((v) => [...v, { ...nueva, k: ++siguiente.current }]);
  const cambiar = (k: number, datos: Partial<Fila>) => setFilas((v) => v.map((f) => (f.k === k ? { ...f, ...datos } : f)));
  const vacia = (tipo: TipoLinea) => ({ tipo, descripcion: "", variante_id: null, cantidad: "1", precio: "" });

  async function buscar() {
    setBuscando(true);
    setAviso(null);
    const salida = await buscarRefacciones(busqueda);
    setBuscando(false);
    if ("error" in salida) setAviso(salida.error);
    else setResultados(salida.filas);
  }

  function teclaBusqueda(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    buscar();
  }

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const boton = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const datos = new FormData(e.currentTarget);
    const conceptos = filas.map((f) => ({ tipo: f.tipo, descripcion: f.descripcion.trim(), variante_id: f.variante_id, cantidad: numero(f.cantidad), precio_centavos: leerPesos(f.precio) }));
    const mal = conceptos.findIndex((c) => !c.descripcion || !c.cantidad || c.precio_centavos === null);
    if (mal >= 0) return setAviso(`Revisa el concepto ${mal + 1}: descripción, cantidad y precio en pesos.`);
    setAviso(null);
    datos.set("lineas", JSON.stringify(conceptos));
    datos.set("intento", boton?.value ?? "guardar");
    startTransition(() => ejecutar(datos));
  }

  return (
    <form className="admin-form tll-editor" onSubmit={enviar} noValidate>
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="clave" value={clave} />
      <div className="field">
        <label htmlFor={`${id}-diag`}>Diagnóstico</label>
        <textarea id={`${id}-diag`} name="diagnostico" rows={3} maxLength={2000} defaultValue={diagnostico} placeholder="Qué encontraste y qué recomiendas" />
      </div>

      <fieldset>
        <legend>Conceptos</legend>
        {filas.length === 0 ? <p className="muted">Agrega la mano de obra y las refacciones.</p> : null}
        <ul className="tll-conceptos">
          {filas.map((f, i) => (
            <li key={f.k}>
              <span className="tll-concepto-tipo">
                {textoTipoLinea[f.tipo]}
                {f.variante_id ? <small>{f.disponible === undefined ? "De inventario" : `${f.disponible} disponibles`}</small> : null}
              </span>
              <label className="tll-concepto-desc">
                <span className="sr-only">Descripción del concepto {i + 1}</span>
                <input value={f.descripcion} maxLength={160} placeholder={f.tipo === "mano_obra" ? "Ajuste de transmisión" : "Refacción"} onChange={(e) => cambiar(f.k, { descripcion: e.target.value })} />
              </label>
              <label>
                <span>Cant.</span>
                <input inputMode="numeric" value={f.cantidad} onChange={(e) => cambiar(f.k, { cantidad: e.target.value })} />
              </label>
              <label>
                <span>Precio</span>
                <input inputMode="decimal" value={f.precio} placeholder="0" onChange={(e) => cambiar(f.k, { precio: e.target.value })} />
              </label>
              <span className="tll-concepto-subtotal cifra">{formatMxn((numero(f.cantidad) ?? 0) * (leerPesos(f.precio) ?? 0))}</span>
              <button type="button" className="tll-quitar" onClick={() => setFilas((v) => v.filter((x) => x.k !== f.k))}>
                Quitar<span className="sr-only"> concepto {i + 1}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="tll-agregar">
          <button type="button" className="secondary-action admin-button boton-chico" onClick={() => agregar(vacia("mano_obra"))}>
            Agregar mano de obra
          </button>
          <button type="button" className="secondary-action admin-button boton-chico" onClick={() => agregar(vacia("refaccion"))}>
            Refacción fuera de inventario
          </button>
        </div>
        <div className="tll-buscador">
          <div className="field">
            <label htmlFor={`${id}-buscar`}>Buscar refacción en inventario</label>
            <input id={`${id}-buscar`} type="search" value={busqueda} maxLength={80} placeholder="Cadena, balatas, SKU…" onChange={(e) => setBusqueda(e.target.value)} onKeyDown={teclaBusqueda} />
          </div>
          <button type="button" className="secondary-action admin-button" onClick={buscar} disabled={buscando}>
            {buscando ? "Buscando…" : "Buscar"}
          </button>
        </div>
        {resultados ? (
          resultados.length === 0 ? (
            <p className="muted" role="status">
              No hay refacciones con ese texto.
            </p>
          ) : (
            <ul className="tll-resultados" aria-label="Refacciones encontradas">
              {resultados.map((r) => (
                <li key={r.variante_id}>
                  <button
                    type="button"
                    onClick={() => {
                      agregar({ tipo: "refaccion", descripcion: r.nombre.slice(0, 160), variante_id: r.variante_id, cantidad: "1", precio: textoPesos(r.precio_centavos), disponible: r.disponible });
                      setResultados(null);
                      setBusqueda("");
                    }}
                  >
                    <span>
                      {r.nombre}
                      <small data-agotada={r.disponible < 1 || undefined}>
                        {r.sku ? `${r.sku} · ` : ""}
                        {r.disponible < 1 ? "Sin existencias" : `${r.disponible} disponibles`}
                      </small>
                    </span>
                    <span className="cifra">{formatMxn(r.precio_centavos)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </fieldset>

      <div className="field">
        <label htmlFor={`${id}-nota`}>Nota para el cliente (opcional)</label>
        <textarea id={`${id}-nota`} name="nota" rows={2} maxLength={500} defaultValue={nota} />
      </div>

      <p className="tll-total" aria-live="polite">
        <span>Total</span>
        <strong className="cifra">{formatMxn(total)}</strong>
      </p>
      <div className="admin-form-actions">
        <button type="submit" value="enviar" className="primary-action admin-button" disabled={pendiente}>
          {pendiente ? "Guardando…" : esCambio ? "Proponer el cambio al cliente" : "Enviar al cliente"}
        </button>
        <button type="submit" value="guardar" className="secondary-action admin-button" disabled={pendiente}>
          Guardar sin enviar
        </button>
        {aviso || estado.error ? (
          <p className="form-alert" role="alert">
            {aviso ?? estado.error}
          </p>
        ) : null}
        {estado.ok && !pendiente && !aviso ? (
          <p className="form-ok" role="status">
            {estado.ok}
          </p>
        ) : null}
      </div>
    </form>
  );
}
