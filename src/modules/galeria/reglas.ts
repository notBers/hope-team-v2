// Reglas de la galería compartidas por el servidor y la interfaz (T026).

export const bucketGaleria = "galeria";
// Archivo recibido: JPEG, PNG o WebP fijos de hasta 10 MiB y 40 MP.
export const tamanoMaximoEntrada = 10 * 1024 * 1024;
export const pixelesMaximos = 40_000_000;
export const tiposAceptados = ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";
// Lado corto mínimo del archivo recibido.
export const ladoMinimo = 200;
// Imagen que se sirve al abrir la foto y miniatura cuadrada para las cuadrículas.
export const ladoMaximoGrande = 2048;
export const ladoMiniatura = 480;
// Fotos por envío desde el cargador y por página.
export const maximoPorEnvio = 30;
export const fotosPorPagina = 24;
export const albumesPorPagina = 12;

export function rutasFoto(albumId: string, fotoId: string) {
  return { grande: `${albumId}/${fotoId}.jpg`, miniatura: `${albumId}/${fotoId}-m.jpg` };
}

export function urlMiniatura(fotoId: string) {
  return `/galeria/miniatura/${fotoId}`;
}

export function urlFotoGrande(fotoId: string) {
  return `/galeria/foto/${fotoId}`;
}

export type EstadoAlbum = "borrador" | "publicado" | "retirado";

export const textoEstadoAlbum: Record<EstadoAlbum, string> = {
  borrador: "Borrador",
  publicado: "Publicado",
  retirado: "Retirado",
};

export const filtrosAlbum = ["activos", "borrador", "publicado", "retirado", "archivados"] as const;
export type FiltroAlbum = (typeof filtrosAlbum)[number];

export function leerFiltroAlbum(valor: string | string[] | undefined): FiltroAlbum {
  return typeof valor === "string" && (filtrosAlbum as readonly string[]).includes(valor) ? (valor as FiltroAlbum) : "activos";
}

// «Cargar más» pide las primeras N filas (?n=48): la página conserva lo ya
// visto y el ancla lleva a la última fila leída.
export function leerCantidad(valor: string | string[] | undefined, paso: number, maximo: number): number {
  if (typeof valor !== "string" || !/^\d{1,4}$/.test(valor)) return paso;
  const n = Number(valor);
  return Math.min(Math.max(paso, Math.ceil(n / paso) * paso), maximo);
}
