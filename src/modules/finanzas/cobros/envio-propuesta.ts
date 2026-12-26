import { createHash } from "node:crypto";
import { mensajeDeError } from "../../academia/admin/validacion";
import { rutaArchivo, type ArchivoLeido } from "../../documentos/archivo";
import { leerCambios, codigoCambio, type CambioDestino, type LineaPropuesta, type ModoPropuesta } from "./propuestas";

// Envío del comprobante con su propuesta (T027). Subir el archivo y registrar
// el pago son dos sistemas: si la respuesta se pierde entre uno y otro, el
// mismo formulario debe poder reenviarse sin duplicar ni perder nada.
// · La ruta sale de la clave y del contenido: reintentar usa el mismo archivo.
// · No se borra nada ante un error. Lo que ningún pago registró se encuentra
//   después con servicio_comprobantes_huerfanos.

export type EnvioPropuesta = {
  usuarioId: string;
  familiaId: string;
  centavos: number;
  fecha: string;
  referencia: string | null;
  modo: ModoPropuesta;
  creditoCentavos: number;
  lineas: LineaPropuesta[];
  sustituye: string | null;
  clave: string;
  areaId: string;
};

type FalloArchivo = { message: string; statusCode?: string; error?: string };
type FalloBase = { code?: string; message: string; details?: string | null };

// Lo que se usa del cliente privilegiado, para poder probar cortes de red.
export type ServicioEnvio = {
  subir: (ruta: string, bytes: Uint8Array, mime: string) => Promise<{ error: FalloArchivo | null }>;
  registrar: (argumentos: Record<string, unknown>) => Promise<{ data: unknown; error: FalloBase | null }>;
};

export type ResultadoEnvio =
  | { ok: true; pagoId: string; propuestaId: string; nuevo: boolean }
  | { ok: false; mensaje: string; cambios?: CambioDestino[]; reintentable: boolean };

const sinConfirmar: ResultadoEnvio = {
  ok: false,
  mensaje: "No pudimos confirmar el envío. Vuelve a enviarlo desde esta misma página: no se registrará dos veces.",
  reintentable: true,
};

// UUID estable para la misma clave y el mismo contenido.
export function archivoDeEnvio(clave: string, huella: string): string {
  const bytes = createHash("sha256").update(`${clave}:${huella}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function yaExiste(fallo: FalloArchivo): boolean {
  return fallo.statusCode === "409" || fallo.error === "Duplicate";
}

export async function enviarPropuesta(servicio: ServicioEnvio, envio: EnvioPropuesta, archivo: ArchivoLeido): Promise<ResultadoEnvio> {
  const huella = createHash("sha256").update(archivo.bytes).digest("hex");
  const ruta = rutaArchivo(envio.familiaId, archivoDeEnvio(envio.clave, huella), archivo.formato);
  try {
    const subida = await servicio.subir(ruta, archivo.bytes, archivo.formato.mime);
    if (subida.error && !yaExiste(subida.error)) {
      return { ok: false, mensaje: "No se pudo subir el comprobante. Inténtalo de nuevo.", reintentable: true };
    }
    const registro = await servicio.registrar({
      p_usuario: envio.usuarioId,
      p_familia: envio.familiaId,
      p_ruta: ruta,
      p_nombre: archivo.nombre,
      p_importe_centavos: envio.centavos,
      p_fecha: envio.fecha,
      p_referencia: envio.referencia,
      p_huella: huella,
      p_modo: envio.modo,
      p_credito_centavos: envio.creditoCentavos,
      p_lineas: envio.lineas.map((l) => ({ cargo_id: l.cargoId, importe_centavos: l.centavos })),
      p_sustituye: envio.sustituye,
      p_clave: envio.clave,
      p_area: envio.areaId,
    });
    if (registro.error) {
      const { code } = registro.error;
      if (code === codigoCambio) {
        return { ok: false, mensaje: registro.error.message, cambios: leerCambios(registro.error.details), reintentable: false };
      }
      if (code === "P0001" || code === "42501") return { ok: false, mensaje: mensajeDeError(registro.error), reintentable: false };
      return sinConfirmar;
    }
    const [fila] = (registro.data ?? []) as { pago_id: string; propuesta_id: string; nuevo: boolean }[];
    return fila ? { ok: true, pagoId: fila.pago_id, propuestaId: fila.propuesta_id, nuevo: fila.nuevo } : sinConfirmar;
  } catch {
    return sinConfirmar;
  }
}
