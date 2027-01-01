import Link from "next/link";
import { reintentarCorreo } from "../acciones";
import type { FilaCorreo, ResumenCorreos } from "../datos";
import { BotonCorreo } from "./boton-correo";

const fecha = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const textoTipo: Record<FilaCorreo["tipo"], string> = { invitacion: "Invitación", recordatorio: "Recordatorio", contrasena: "Contraseña", prueba: "Prueba" };
const textoEstado: Record<FilaCorreo["estado"], [string, string]> = {
  en_cola: ["En cola", "acero"],
  enviando: ["Enviando", "acero"],
  enviado: ["Enviado", "ok"],
  fallido: ["No salió", "peligro"],
  cancelado: ["No hizo falta", "tenue"],
};

export function HistorialCorreos({ correos, espera }: { correos: ResumenCorreos; espera: boolean }) {
  if (correos.filas.length === 0) return <p className="empty-note">Todavía no sale ningún correo.</p>;
  return (
    <>
      {espera ? <BotonCorreo accion={reintentarCorreo.bind(null, null)} boton="Enviar ahora los que esperan" /> : null}
      <ul className="filas" aria-label="Correos enviados">
        {correos.filas.map((c) => {
          const [texto, tono] = textoEstado[c.estado];
          return (
            <li key={c.id} className="fila fila-acceso">
              <div className="fila-cuerpo">
                {c.familia_id ? (
                  <Link className="enlace" href={`/admin/familias/${c.familia_id}`}>
                    {c.nombre}
                  </Link>
                ) : (
                  <span>{c.nombre}</span>
                )}
                <span className="muted">
                  {textoTipo[c.tipo]}
                  {c.nombre === c.destino ? "" : ` · ${c.destino}`} · {fecha.format(new Date(c.enviado_en ?? c.creado_en))}
                </span>
                {c.motivo ? <span className="muted">{c.motivo}</span> : null}
              </div>
              <span className="estado-tag" data-tono={tono}>
                {texto}
              </span>
              {c.estado === "fallido" ? <BotonCorreo accion={reintentarCorreo.bind(null, c.id)} boton="Reintentar" etiqueta={`Reintentar el correo de ${c.nombre}`} /> : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
