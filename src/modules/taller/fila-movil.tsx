import Link from "next/link";
import { atrasado, formatearDiaCorto, nombreBici, numeroVoucher, textoEstado, tonoEstado } from "./estados";
import { TramoMini } from "./tramo";
import type { Fila } from "./tipos";

// Fila de trabajo del mecánico: un objetivo grande con lo que se mira de reojo.
export function FilaMecanico({ v, hoy }: { v: Fila; hoy: string }) {
  const tarde = atrasado(v, hoy);
  return (
    <li>
      <Link href={`/mecanico/vouchers/${v.id}`} className="tll-movil" data-tarde={tarde || undefined}>
        <span className="tll-movil-cabeza">
          <strong>{nombreBici(v.bicicleta)}</strong>
          <span className="cifra muted">{numeroVoucher(v.numero)}</span>
        </span>
        <span className="tll-movil-titulo">{v.titulo}</span>
        <span className="tll-movil-pie">
          <span className="estado-tag" data-tono={tonoEstado[v.estado]}>
            {textoEstado[v.estado]}
          </span>
          <TramoMini estado={v.estado} />
          {v.prometido_para && v.estado !== "entregado" && v.estado !== "cancelado" ? (
            <span className="tll-fecha" data-tarde={tarde || undefined}>
              {tarde ? "Atrasada, era" : "Para"} {formatearDiaCorto(v.prometido_para)}
            </span>
          ) : null}
        </span>
      </Link>
    </li>
  );
}
