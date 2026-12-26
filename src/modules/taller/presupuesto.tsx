import { formatMxn } from "../../shared/format-mxn";
import { compararPresupuestos, textoTipoLinea, totalPorTipo } from "./estados";
import type { Linea, Presupuesto } from "./tipos";

// El presupuesto como se le lee a alguien en el mostrador: mano de obra,
// refacciones y total. Los importes vienen calculados de la base.

export function Desglose({ presupuesto }: { presupuesto: Presupuesto }) {
  const tipos = (["mano_obra", "refaccion"] as const).filter((t) => presupuesto.lineas.some((l) => l.tipo === t));
  if (presupuesto.lineas.length === 0) return <p className="muted">Sin conceptos todavía.</p>;
  return (
    <div className="tll-desglose">
      {tipos.map((tipo) => (
        <section key={tipo} aria-label={textoTipoLinea[tipo]}>
          <h3>
            <span>{textoTipoLinea[tipo]}</span>
            <span className="cifra">{formatMxn(totalPorTipo(presupuesto.lineas, tipo))}</span>
          </h3>
          <ul>
            {presupuesto.lineas
              .filter((l) => l.tipo === tipo)
              .map((l) => (
                <li key={l.id}>
                  <span>
                    {l.descripcion}
                    {l.cantidad > 1 ? (
                      <small>
                        {l.cantidad} × {formatMxn(l.precio_centavos)}
                      </small>
                    ) : null}
                  </span>
                  <span className="cifra">{formatMxn(l.subtotal_centavos)}</span>
                </li>
              ))}
          </ul>
        </section>
      ))}
      <p className="tll-total">
        <span>Total</span>
        <strong className="cifra">{formatMxn(presupuesto.total_centavos)}</strong>
      </p>
    </div>
  );
}

const textoCambio = { nuevo: "Nuevo", quitado: "Se quita", cambiado: "Cambia", igual: "Igual" } as const;
const tonoCambio = { nuevo: "oro", quitado: "peligro", cambiado: "alerta", igual: "acero" } as const;

const detalle = (l: Linea) => (l.cantidad > 1 ? `${l.cantidad} × ${formatMxn(l.precio_centavos)}` : formatMxn(l.precio_centavos));

export function CambioDePresupuesto({ aprobado, propuesto }: { aprobado: Presupuesto; propuesto: Presupuesto }) {
  const cambios = compararPresupuestos(aprobado.lineas, propuesto.lineas);
  const diferencia = propuesto.total_centavos - aprobado.total_centavos;
  return (
    <div className="tll-desglose">
      <ul>
        {cambios.map((c, i) => (
          <li key={i} data-cambio={c.tipo}>
            <span>
              {c.descripcion}
              <small>
                <span className="estado-tag" data-tono={tonoCambio[c.tipo]}>
                  {textoCambio[c.tipo]}
                </span>
                {c.tipo === "cambiado" ? ` antes ${detalle(c.antes!)}, ahora ${detalle(c.ahora!)}` : null}
              </small>
            </span>
            <span className="cifra">{c.ahora ? formatMxn(c.ahora.subtotal_centavos) : <s>{formatMxn(c.antes!.subtotal_centavos)}</s>}</span>
          </li>
        ))}
      </ul>
      <dl className="tll-comparacion">
        <div>
          <dt>Aprobado</dt>
          <dd className="cifra">{formatMxn(aprobado.total_centavos)}</dd>
        </div>
        <div>
          <dt>Propuesto</dt>
          <dd className="cifra">{formatMxn(propuesto.total_centavos)}</dd>
        </div>
        <div>
          <dt>Diferencia</dt>
          <dd className="cifra">{diferencia === 0 ? "Sin cambio" : `${diferencia > 0 ? "+" : "−"}${formatMxn(Math.abs(diferencia))}`}</dd>
        </div>
      </dl>
    </div>
  );
}
