import { formatearMomento, textoEstado, textoRolAutor } from "./estados";
import type { Evento, Rol } from "./tipos";

// Historial en orden cronológico. Las notas internas solo llegan a quien puede verlas.
export function Historial({ eventos, rol }: { eventos: Evento[]; rol: Rol }) {
  const orden = [...eventos].sort((a, b) => a.id - b.id);
  return (
    <ol className="tll-historial">
      {orden.map((e) => (
        <li key={e.id} data-tipo={e.tipo}>
          <p className="tll-historial-texto">{e.mensaje ?? (e.estado_a ? textoEstado[e.estado_a] : "Actualización")}</p>
          <p className="tll-historial-meta">
            <time dateTime={e.creado_en}>{formatearMomento(e.creado_en)}</time>
            {rol === "familia" ? ` · ${e.rol === "cliente" ? "Tú" : textoRolAutor[e.rol]}` : ` · ${e.autor}`}
            {e.mensaje && e.estado_a ? ` · ${textoEstado[e.estado_a]}` : ""}
            {!e.visible_cliente ? " · Interno" : ""}
          </p>
        </li>
      ))}
    </ol>
  );
}
