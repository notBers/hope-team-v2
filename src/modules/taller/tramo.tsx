import { etapas, textoEstado } from "./estados";
import type { Estado } from "./tipos";

// El recorrido de un trabajo dibujado como el perfil de elevación de un tramo:
// lo andado va en línea firme, lo que falta punteado y la bici marca dónde va.
// Las alturas son fijas; solo cambia hasta dónde se ha llegado.

const ALTO = 40;
const ALTURAS = [33, 24, 28, 15, 19, 9, 13];
const PASO = 100;
const x = (i: number) => i * PASO;
const linea = (desde: number, hasta: number) =>
  ALTURAS.slice(desde, hasta + 1)
    .map((y, i) => {
      const n = desde + i;
      if (i === 0) return `M${x(n)} ${y}`;
      // Cada subida o bajada llega con una curva corta, como una cota real.
      return `C${x(n - 1) + PASO * 0.45} ${ALTURAS[n - 1]} ${x(n) - PASO * 0.45} ${y} ${x(n)} ${y}`;
    })
    .join("");

const ANCHO = PASO * (etapas.length - 1);

function Perfil({ actual }: { actual: number }) {
  return (
    <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {actual > 0 ? <path className="tramo-relleno" d={`${linea(0, actual)}L${x(actual)} ${ALTO}L0 ${ALTO}Z`} /> : null}
      {actual < etapas.length - 1 ? <path className="tramo-resto" d={linea(Math.max(actual, 0), etapas.length - 1)} /> : null}
      {actual > 0 ? <path className="tramo-andado" d={linea(0, actual)} /> : null}
    </svg>
  );
}

const indice = (estado: Estado) => etapas.indexOf(estado as (typeof etapas)[number]);

export function Tramo({ estado }: { estado: Estado }) {
  const actual = indice(estado);
  const cancelado = estado === "cancelado";
  return (
    <div className="tramo" data-estado={estado}>
      <p className="tramo-ahora">
        <strong>{textoEstado[estado]}</strong>
        {cancelado ? null : <span>Etapa {actual + 1} de {etapas.length}</span>}
      </p>
      <div className="tramo-perfil">
        <Perfil actual={actual} />
        {cancelado
          ? null
          : etapas.map((e, i) => (
              <span
                key={e}
                className={i === actual ? "tramo-punto tramo-aqui" : i < actual ? "tramo-punto tramo-hecho" : "tramo-punto"}
                style={{ left: `${(x(i) / ANCHO) * 100}%`, top: `${(ALTURAS[i] / ALTO) * 100}%` }}
                aria-hidden="true"
              />
            ))}
      </div>
      {cancelado ? null : (
        <ol className="tramo-etapas" aria-label="Etapas del trabajo">
          {etapas.map((e, i) => (
            <li key={e} aria-current={i === actual ? "step" : undefined} data-hecha={i < actual ? "" : undefined}>
              {textoEstado[e]}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// Versión de fila: solo el perfil, el texto va al lado en la etiqueta de estado.
export function TramoMini({ estado }: { estado: Estado }) {
  return (
    <span className="tramo-mini" data-estado={estado}>
      <Perfil actual={indice(estado)} />
    </span>
  );
}
