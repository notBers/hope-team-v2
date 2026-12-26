"use client";

import Link from "next/link";
import { useState } from "react";
import { formatMxn } from "../../../shared/format-mxn";
import { agregarAlCarrito } from "../carrito";
import { textoDisponible, type VarianteCatalogo } from "../catalogo";
import { maximaCantidad, maximoLineas } from "../validacion";
import { useCarrito } from "./usar-carrito";

export function SelectorVariante({ cuenta, variantes }: { cuenta: string; variantes: VarianteCatalogo[] }) {
  const { lineas, cambiar } = useCarrito(cuenta);
  const [elegida, setElegida] = useState((variantes.find((v) => v.disponible > 0) ?? variantes[0]).id);
  const [cantidad, setCantidad] = useState(1);
  const [aviso, setAviso] = useState("");
  const variante = variantes.find((v) => v.id === elegida) ?? variantes[0];
  const enCarrito = lineas?.find((l) => l.variante === variante.id)?.cantidad ?? 0;
  const libres = Math.max(0, Math.min(variante.disponible, maximaCantidad) - enCarrito);
  const sinCupo = enCarrito === 0 && (lineas?.length ?? 0) >= maximoLineas;
  const pedir = Math.min(cantidad, Math.max(libres, 1));

  function agregar() {
    cambiar((actuales) => agregarAlCarrito(actuales, variante.id, pedir, variante.disponible));
    setCantidad(1);
    setAviso(`Agregaste ${pedir} de ${variante.nombre} al carrito.`);
  }

  return (
    <div className="tnd-compra">
      <p className="tnd-precio tnd-precio-grande">{formatMxn(variante.precio)}</p>
      <fieldset className="tnd-variantes">
        <legend>Opción</legend>
        {variantes.map((v) => (
          <label key={v.id} className="tnd-variante" data-agotada={v.disponible === 0 ? "" : undefined}>
            <input
              type="radio"
              name="variante"
              value={v.id}
              checked={v.id === variante.id}
              onChange={() => {
                setElegida(v.id);
                setCantidad(1);
                setAviso("");
              }}
            />
            <span>{v.nombre}</span>
          </label>
        ))}
      </fieldset>
      <p className="tnd-existencias">
        <span className="estado-tag" data-tono={variante.disponible === 0 ? "peligro" : variante.disponible <= 3 ? "alerta" : "ok"}>
          {textoDisponible(variante.disponible)}
        </span>
        {variante.sku ? <span className="tenue">SKU {variante.sku}</span> : null}
      </p>
      <div className="tnd-agregar">
        <div className="tnd-cantidad" role="group" aria-label="Cantidad">
          <button type="button" aria-label="Una pieza menos" disabled={pedir <= 1} onClick={() => setCantidad(pedir - 1)}>
            −
          </button>
          <output aria-live="polite">{pedir}</output>
          <button type="button" aria-label="Una pieza más" disabled={pedir >= libres} onClick={() => setCantidad(pedir + 1)}>
            +
          </button>
        </div>
        <button type="button" className="primary-action admin-button" disabled={lineas === null || libres === 0 || sinCupo} onClick={agregar}>
          {variante.disponible === 0 ? "Agotado" : "Agregar al carrito"}
        </button>
      </div>
      {enCarrito > 0 ? <p className="field-help">Ya tienes {enCarrito} en el carrito.</p> : null}
      {sinCupo ? <p className="field-help">El carrito admite hasta {maximoLineas} productos distintos.</p> : null}
      {aviso ? (
        <p className="form-ok" role="status">
          {aviso} <Link href="/portal/tienda/carrito">Ver carrito</Link>
        </p>
      ) : null}
    </div>
  );
}
