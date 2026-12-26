import "server-only";
import sharp from "sharp";
import { detectarFormatoFoto } from "../fotos/imagen";

// El navegador ya la reduce; el servidor no se fía: valida y vuelve a codificar.
export const ladoMaximoTaller = 1600;
const tamanoMaximo = 4 * 1024 * 1024;

export type FotoTaller = { bytes: Uint8Array; ancho: number; alto: number };

export async function procesarFotoTaller(valor: FormDataEntryValue | null): Promise<{ foto: FotoTaller } | { error: string }> {
  if (!(valor instanceof File) || valor.size === 0) return { error: "Elige una foto." };
  if (valor.size > tamanoMaximo) return { error: "La foto pesa demasiado. Toma otra o elige una más liviana." };
  const bytes = new Uint8Array(await valor.arrayBuffer());
  const formato = detectarFormatoFoto(bytes);
  if (!formato) return { error: "El archivo no es una foto JPG, PNG o WebP." };
  try {
    const opciones = { limitInputPixels: 40_000_000, failOn: "warning" as const };
    const datos = await sharp(bytes, opciones).metadata();
    if (datos.format !== formato || (datos.pages ?? 1) > 1) return { error: "No pudimos leer la foto." };
    // Sin withMetadata: la salida no lleva EXIF ni ubicación.
    const salida = await sharp(bytes, opciones)
      .autoOrient()
      .resize(ladoMaximoTaller, ladoMaximoTaller, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { foto: { bytes: new Uint8Array(salida.data), ancho: salida.info.width, alto: salida.info.height } };
  } catch {
    return { error: "No pudimos leer la foto." };
  }
}
