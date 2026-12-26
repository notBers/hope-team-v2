import { textoTipoBici } from "../taller/estados";
import type { Bicicleta } from "./admin/datos";

export function ListaBicicletas({ bicicletas, vacio }: { bicicletas: Bicicleta[]; vacio: string }) {
  if (bicicletas.length === 0) return <p className="empty-note">{vacio}</p>;
  return (
    <ul className="filas">
      {bicicletas.map((b) => (
        <li key={b.id} className="fila">
          <div className="fila-cuerpo">
            <strong>
              {b.marca} {b.modelo}
            </strong>
            <span className="muted">
              {[textoTipoBici[b.tipo] ?? b.tipo, b.anio, b.talla && `Talla ${b.talla}`, b.rodada && `Rodada ${b.rodada}`, b.color, b.serie && `Serie ${b.serie}`]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
