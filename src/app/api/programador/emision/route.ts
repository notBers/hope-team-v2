import { createHash, timingSafeEqual } from "node:crypto";
import { createPrivilegedSupabaseClient } from "../../../../shared/supabase/privileged";

// Punto de entrada del programador de emisión. Lo llama una tarea programada
// del servidor con `Authorization: Bearer <PROGRAMADOR_EMISION_SECRETO>`.
// Cada llamada a la base procesa un lote pequeño en su propia transacción;
// aquí se repite hasta que no queden pendientes o se agote el tiempo. La fecha
// la pone la base (hora de México): este punto no acepta otra.

export const dynamic = "force-dynamic";

const segundos = 25;
const maximoLlamadas = 40;

function autorizado(cabecera: string | null): boolean | null {
  const secreto = process.env.PROGRAMADOR_EMISION_SECRETO;
  if (!secreto || secreto.length < 32) return null;
  const recibido = /^Bearer (.+)$/.exec(cabecera ?? "")?.[1] ?? "";
  // Se comparan resúmenes de igual largo para no revelar nada por el tiempo.
  const a = createHash("sha256").update(recibido).digest();
  const b = createHash("sha256").update(secreto).digest();
  return timingSafeEqual(a, b);
}

type Resultado = { pausado: boolean; fecha: string; lote_id?: string | null; procesados?: number; pendientes?: number };

export async function POST(peticion: Request) {
  const permiso = autorizado(peticion.headers.get("authorization"));
  if (permiso === null) return Response.json({ error: "El programador no está configurado en este entorno." }, { status: 503 });
  if (!permiso) return Response.json({ error: "No autorizado." }, { status: 401 });

  const supabase = createPrivilegedSupabaseClient();
  // Primero se liberan las reservas vencidas de la tienda (T023): su saldo
  // vuelve a la familia antes de que la emisión lo aplique a cargos nuevos.
  // Un fallo aquí no detiene la emisión; se reintenta en la siguiente llamada.
  const reservas = await supabase.rpc("servicio_vencer_reservas");
  if (reservas.error) console.error("Programador: no se liberaron las reservas vencidas", reservas.error.code);
  const reservasLiberadas = reservas.error ? null : (reservas.data as number);
  const limite = Date.now() + segundos * 1000;
  let procesados = 0;
  let llamadas = 0;
  let ultimo: Resultado | null = null;
  while (llamadas < maximoLlamadas) {
    const { data, error } = await supabase.rpc("servicio_ejecutar_programador");
    llamadas += 1;
    if (error) {
      console.error("Programador de emisión: la base rechazó la ejecución", error.code);
      return Response.json({ error: "La ejecución falló.", procesados, llamadas, reservas_liberadas: reservasLiberadas }, { status: 500 });
    }
    ultimo = data as Resultado;
    procesados += ultimo.procesados ?? 0;
    if (ultimo.pausado || (ultimo.pendientes ?? 0) === 0 || Date.now() > limite) break;
  }
  return Response.json({
    pausado: ultimo?.pausado ?? false,
    fecha: ultimo?.fecha ?? null,
    procesados,
    pendientes: ultimo?.pendientes ?? 0,
    llamadas,
    reservas_liberadas: reservasLiberadas,
  });
}
