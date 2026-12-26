import { formatMxn, formatMxnCorto } from "./format-mxn";

export type SerieBarras = { clave: string; nombre: string; valores: number[] };

// Barras agrupadas en SVG de servidor: sin librería ni JavaScript en el cliente.
// La tabla equivalente queda para lectores de pantalla.
export function GraficaBarras({ titulo, etiquetas, series }: { titulo: string; etiquetas: string[]; series: SerieBarras[] }) {
  const W = 640, H = 220, izq = 62, abajo = 26, arriba = 10;
  const maximo = Math.max(1, ...series.flatMap((s) => s.valores));
  const paso = pasoLegible(maximo / 100 / 4) * 100;
  const tope = Math.ceil(maximo / paso) * paso;
  const y = (v: number) => arriba + (H - arriba - abajo) * (1 - v / tope);
  const grupo = (W - izq) / etiquetas.length;
  const barra = Math.min(20, (grupo - 14) / series.length - 2);
  const marcas = Array.from({ length: Math.round(tope / paso) + 1 }, (_, i) => i * paso);
  return (
    <figure className="grafica">
      <figcaption>
        <h2>{titulo}</h2>
        <ul className="grafica-leyenda">
          {series.map((s) => (
            <li key={s.clave} data-serie={s.clave}>
              {s.nombre}
            </li>
          ))}
        </ul>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
        {marcas.map((m) => (
          <g key={m}>
            <line x1={izq} x2={W} y1={y(m)} y2={y(m)} className={m === 0 ? "grafica-base" : "grafica-guia"} />
            <text x={izq - 8} y={y(m) + 4} textAnchor="end">
              {compacto(m)}
            </text>
          </g>
        ))}
        {etiquetas.map((e, i) => {
          const x0 = izq + grupo * i + (grupo - series.length * (barra + 3)) / 2;
          return (
            <g key={e}>
              {series.map((s, j) =>
                s.valores[i] > 0 ? (
                  <rect key={s.clave} data-serie={s.clave} x={x0 + j * (barra + 3)} y={y(s.valores[i])} width={barra} height={Math.max(1, y(0) - y(s.valores[i]))}>
                    <title>{`${s.nombre}, ${e}: ${formatMxn(s.valores[i])}`}</title>
                  </rect>
                ) : null,
              )}
              <text x={izq + grupo * (i + 0.5)} y={H - 6} textAnchor="middle">
                {e}
              </text>
            </g>
          );
        })}
      </svg>
      <table className="sr-only">
        <caption>{titulo}</caption>
        <thead>
          <tr>
            <th>Mes</th>
            {series.map((s) => (
              <th key={s.clave}>{s.nombre}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {etiquetas.map((e, i) => (
            <tr key={e}>
              <th>{e}</th>
              {series.map((s) => (
                <td key={s.clave}>{formatMxn(s.valores[i])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function pasoLegible(bruto: number) {
  const base = 10 ** Math.floor(Math.log10(Math.max(bruto, 1)));
  return [1, 2, 2.5, 5, 10].map((m) => m * base).find((v) => v >= bruto) ?? 10 * base;
}

function compacto(centavos: number) {
  const pesos = centavos / 100;
  return pesos >= 1000 ? `$${(pesos / 1000).toLocaleString("es-MX", { maximumFractionDigits: 1 })}k` : formatMxnCorto(centavos);
}
