import "server-only";
import { createPrivilegedSupabaseClient } from "../../shared/supabase/privileged";
import { direccionPublica, transporteDe } from "./config";
import { componer, type TipoCorreo } from "./plantillas";
import { abrirTransporte } from "./transportes";

type Tomado = { id: string; tipo: TipoCorreo; destino: string; nombre: string; token: string | null; caduca_en: string | null };

// Entrega lo que está en la cola, de uno en uno. La base reparte: dos tandas a la vez no toman el mismo correo.
// Lo que no alcance a salir lo retoma la siguiente tanda (otra acción, abrir Accesos o la tarea diaria).
export async function vaciarCola(segundos = 200): Promise<number> {
  const transporte = transporteDe(process.env);
  const base = direccionPublica(process.env);
  if (!transporte || !base) return 0;
  const supabase = createPrivilegedSupabaseClient();
  const { entregar, cerrar } = abrirTransporte(transporte);
  const limite = Date.now() + segundos * 1000;
  let enviados = 0;
  try {
    while (Date.now() < limite) {
      const { data, error } = await supabase.rpc("servicio_tomar_correo", { p_transporte: transporte.tipo, p_dia: transporte.dia, p_mes: transporte.mes });
      if (error) {
        console.error("Correo: la base no entregó el siguiente", error.code);
        break;
      }
      const correo = (data as Tomado[])[0];
      if (!correo) break;
      const r = await entregar(correo.destino, componer({ tipo: correo.tipo, destino: correo.destino, token: correo.token, caduca: correo.caduca_en }, base));
      const cierre = await supabase.rpc("servicio_confirmar_correo", { p_correo: correo.id, p_resultado: r.resultado, p_motivo: r.resultado === "enviado" ? null : r.motivo });
      if (cierre.error) console.error("Correo: no se guardó el resultado", cierre.error.code);
      if (r.resultado === "enviado") enviados += 1;
      else console.error("Correo: no salió", correo.id, r.resultado, r.motivo);
      if (r.resultado === "pausar") break;
    }
  } finally {
    cerrar();
  }
  return enviados;
}
