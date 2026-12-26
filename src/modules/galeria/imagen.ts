import sharp from "sharp";
import { detectarFormatoFoto } from "../fotos/imagen";
import { ladoMaximoGrande, ladoMiniatura, ladoMinimo, pixelesMaximos, tamanoMaximoEntrada } from "./reglas";

// Procesado de una foto de la galería en el servidor. Se reexporta siempre:
// la salida no conserva EXIF, ubicación, perfiles ni miniaturas incrustadas.

export type FotoGaleria = { grande: Uint8Array; miniatura: Uint8Array; ancho: number; alto: number };

export async function procesarFotoGaleria(valor: FormDataEntryValue | null): Promise<{ foto: FotoGaleria } | { error: string }> {
  if (!(valor instanceof File) || valor.size === 0) return { error: "Elige una foto." };
  if (valor.size > tamanoMaximoEntrada) return { error: "La foto pesa más de 10 MB." };
  const bytes = new Uint8Array(await valor.arrayBuffer());
  const formato = detectarFormatoFoto(bytes);
  if (!formato) return { error: "El archivo no es una foto JPG, PNG o WebP." };

  try {
    const opciones = { limitInputPixels: pixelesMaximos, failOn: "warning" as const };
    const datos = await sharp(bytes, opciones).metadata();
    if (datos.format !== formato) return { error: "No pudimos leer la foto." };
    if ((datos.pages ?? 1) > 1) return { error: "La foto tiene animación. Sube una imagen fija." };
    const { width, height } = datos.autoOrient;
    if (Math.min(width, height) < ladoMinimo) return { error: `La foto es muy pequeña: el lado corto debe tener al menos ${ladoMinimo} px.` };

    // Sin withMetadata: ni EXIF ni GPS llegan a la salida.
    const grande = await sharp(bytes, opciones)
      .autoOrient()
      .resize(ladoMaximoGrande, ladoMaximoGrande, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const miniatura = await sharp(grande.data)
      .resize(ladoMiniatura, ladoMiniatura, { fit: "cover", position: "centre" })
      .jpeg({ quality: 78, mozjpeg: true })
      .toBuffer();
    return {
      foto: {
        grande: new Uint8Array(grande.data),
        miniatura: new Uint8Array(miniatura),
        ancho: grande.info.width,
        alto: grande.info.height,
      },
    };
  } catch {
    return { error: "No pudimos leer la foto." };
  }
}
