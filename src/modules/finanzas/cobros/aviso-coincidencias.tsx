import Link from "next/link";
import { formatMxn } from "../../../shared/format-mxn";
import { formatearDia } from "../planes/vigencia";
import { textoMotivoCoincidencia, type CoincidenciaPago } from "./coincidencias";
import { numeroRecibo, textoMedio } from "./saldos";
import { maximoMotivoCoincidencia } from "./validacion";

const textoEstado = { en_revision: "En revisión", validado: "Validado" } as const;

// Aparece dentro del formulario cuando la base detuvo el registro o la
// validación por un pago parecido. Para continuar hay que escribir el motivo;
// si es el mismo abono, no se registra otra vez.
export function AvisoCoincidencias({ coincidencias, id }: { coincidencias: CoincidenciaPago[]; id: string }) {
  return (
    <div className="coincidencias" role="group" aria-labelledby={`${id}-titulo`}>
      <h3 id={`${id}-titulo`}>{coincidencias.length === 1 ? "Pago parecido ya registrado" : "Pagos parecidos ya registrados"}</h3>
      {coincidencias.length > 0 ? (
        <ul>
          {coincidencias.map((c) => (
            <li key={c.id}>
              <Link href={`/admin/pagos/${c.id}`} target="_blank" rel="noopener">
                {c.recibo_numero !== null ? `Recibo ${numeroRecibo(c.recibo_numero)}` : "Comprobante"} · {formatMxn(c.importe_centavos)}
              </Link>
              <span>
                {textoMedio[c.medio]} del {formatearDia(c.fecha_pago)}
                {c.referencia ? ` · ${c.referencia}` : ""} · {textoEstado[c.estado]}
              </span>
              <span className="coincidencia-motivo">{textoMotivoCoincidencia[c.motivo]}{c.otra_familia ? ", en la cuenta de otra familia" : ""}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p>Si es el mismo abono, no lo registres otra vez. Si es un pago distinto, explica por qué y vuelve a enviar.</p>
      <div className="field">
        <label htmlFor={`${id}-motivo`}>Motivo para registrarlo como pago distinto</label>
        <textarea id={`${id}-motivo`} name="motivo_coincidencia" required maxLength={maximoMotivoCoincidencia} rows={2} />
      </div>
    </div>
  );
}
