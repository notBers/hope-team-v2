import sharp from "sharp";
import { anchoMinimoRecorte, anchoSalida, tamanoMaximoFoto } from "./reglas";

// Reglas de la foto de perfil aplicadas en el servidor antes de guardar.

// Límite de decodificación: evita imágenes diminutas en bytes y enormes en píxeles.
const pixelesMaximos = 40_000_000;

type FormatoFoto = "jpeg" | "png" | "webp";

export function detectarFormatoFoto(bytes: Uint8Array): FormatoFoto | null {
  const empieza = (firma: number[], desde = 0) => firma.every((valor, i) => bytes[desde + i] === valor);
  if (empieza([0xff, 0xd8, 0xff])) return "jpeg";
  if (empieza([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (empieza([0x52, 0x49, 0x46, 0x46]) && empieza([0x57, 0x45, 0x42, 0x50], 8)) return "webp";
  return null;
}

// Recorte en fracciones de la imagen ya orientada (0 a 1).
export type Recorte = { x: number; y: number; ancho: number; alto: number };
type Rect = { left: number; top: number; width: number; height: number };

export function leerRecorte(form: FormData): Recorte | null {
  const valores = ["recorte_x", "recorte_y", "recorte_ancho", "recorte_alto"].map((campo) => {
    const valor = form.get(campo);
    return typeof valor === "string" && valor.trim() !== "" ? Number(valor) : Number.NaN;
  });
  if (valores.some((v) => !Number.isFinite(v))) return null;
  const [x, y, ancho, alto] = valores;
  return { x, y, ancho, alto };
}

// Rectángulo 3:4 en píxeles dentro de la imagen. Sin recorte (o con uno fuera
// de rango) usa el mayor rectángulo centrado.
export function rectanguloRecorte(ancho: number, alto: number, recorte: Recorte | null): Rect {
  const valido =
    recorte !== null &&
    recorte.x >= 0 &&
    recorte.y >= 0 &&
    recorte.ancho > 0 &&
    recorte.alto > 0 &&
    recorte.x + recorte.ancho <= 1.0001 &&
    recorte.y + recorte.alto <= 1.0001;
  let left: number, top: number, w: number, h: number;
  if (valido) {
    left = recorte.x * ancho;
    top = recorte.y * alto;
    w = recorte.ancho * ancho;
    h = recorte.alto * alto;
  } else {
    left = 0;
    top = 0;
    w = ancho;
    h = alto;
  }
  // Ajusta a 3:4 reduciendo el lado sobrante alrededor del centro.
  const centroX = left + w / 2;
  const centroY = top + h / 2;
  if (w * 4 > h * 3) w = (h * 3) / 4;
  else h = (w * 4) / 3;
  const width = Math.max(1, Math.min(ancho, Math.floor(w)));
  const height = Math.max(1, Math.min(alto, Math.round((width * 4) / 3)));
  return {
    left: Math.min(Math.max(0, Math.round(centroX - width / 2)), ancho - width),
    top: Math.min(Math.max(0, Math.round(centroY - height / 2)), alto - height),
    width,
    height,
  };
}

export type FotoProcesada = { bytes: Uint8Array; ancho: number; alto: number };

export async function procesarFoto(valor: FormDataEntryValue | null, recorte: Recorte | null): Promise<{ foto: FotoProcesada } | { error: string }> {
  if (!(valor instanceof File) || valor.size === 0) return { error: "Elige una foto." };
  if (valor.size > tamanoMaximoFoto) return { error: "La foto pesa más de 4 MB. Elige una más liviana." };
  const bytes = new Uint8Array(await valor.arrayBuffer());
  const formato = detectarFormatoFoto(bytes);
  if (!formato) return { error: "Sube la foto en JPG, PNG o WebP." };

  try {
    const opciones = { limitInputPixels: pixelesMaximos, failOn: "warning" as const };
    const datos = await sharp(bytes, opciones).metadata();
    if (datos.format !== formato) return { error: "No pudimos leer la foto. Elige otra imagen." };
    if ((datos.pages ?? 1) > 1) return { error: "Sube una foto fija, sin animación." };
    const { width, height } = datos.autoOrient;
    const rect = rectanguloRecorte(width, height, recorte);
    if (rect.width < anchoMinimoRecorte) return { error: "La foto o el recorte es muy pequeño. Usa una imagen más grande o amplía el recorte." };

    const ancho = Math.min(anchoSalida, rect.width);
    const alto = Math.round((ancho * 4) / 3);
    // Sin withMetadata: la salida no conserva EXIF, ubicación ni perfiles.
    const salida = await sharp(bytes, opciones)
      .autoOrient()
      .extract(rect)
      .resize(ancho, alto, { fit: "fill" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { foto: { bytes: new Uint8Array(salida.data), ancho: salida.info.width, alto: salida.info.height } };
  } catch {
    return { error: "No pudimos leer la foto. Elige otra imagen." };
  }
}
