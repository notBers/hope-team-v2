import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

// Reglas de tamaño y formato aplicadas en el servidor antes de guardar.

export const bucketDocumentos = "documentos-familias";
export const tamanoMaximo = 4 * 1024 * 1024;
export const tiposAceptados = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

export type Formato = { mime: "application/pdf" | "image/jpeg" | "image/png"; extension: "pdf" | "jpg" | "png" };

// Identifica el formato por sus primeros bytes, no por el nombre ni por el tipo
// que declara el navegador.
export function detectarFormato(bytes: Uint8Array): Formato | null {
  const empieza = (firma: number[]) => firma.every((valor, i) => bytes[i] === valor);
  if (empieza([0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: "application/pdf", extension: "pdf" };
  if (empieza([0xff, 0xd8, 0xff])) return { mime: "image/jpeg", extension: "jpg" };
  if (empieza([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", extension: "png" };
  return null;
}

async function formatoCompleto(bytes: Uint8Array, formato: Formato): Promise<boolean> {
  try {
    if (formato.extension === "pdf") {
      const documento = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
      return documento.getPageCount() > 0;
    }

    const imagen = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "warning" });
    const { format } = await imagen.metadata();
    if (format !== (formato.extension === "jpg" ? "jpeg" : "png")) return false;
    await imagen.stats();
    return true;
  } catch {
    return false;
  }
}

// Nombre visible del archivo: sin carpetas ni caracteres de control, máximo 120.
export function nombreVisible(nombre: string): string {
  const base = nombre.split(/[\\/]/).pop() ?? "";
  const limpio = base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return (limpio || "documento").slice(0, 120).toWellFormed();
}

export type ArchivoLeido = { bytes: Uint8Array; formato: Formato; nombre: string };

export async function leerArchivo(valor: FormDataEntryValue | null): Promise<{ datos: ArchivoLeido } | { error: string }> {
  if (!(valor instanceof File) || valor.size === 0) return { error: "Elige un archivo." };
  if (valor.size > tamanoMaximo) return { error: "El archivo pesa más de 4 MB. Sube una foto o un PDF más liviano." };
  const bytes = new Uint8Array(await valor.arrayBuffer());
  const formato = detectarFormato(bytes);
  if (!formato) return { error: "Sube el documento en PDF, JPG o PNG." };
  if (!(await formatoCompleto(bytes, formato))) return { error: "No pudimos leer el archivo. Sube un PDF o una imagen válida." };
  return { datos: { bytes, formato, nombre: nombreVisible(valor.name) } };
}

export function rutaArchivo(alumnoId: string, archivoId: string, formato: Formato): string {
  return `${alumnoId}/${archivoId}.${formato.extension}`;
}

export function formatearTamano(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
