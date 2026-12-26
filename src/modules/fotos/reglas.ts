// Reglas de la foto de perfil compartidas por el servidor y el editor.

export const bucketFotos = "fotos-perfil";
export const tamanoMaximoFoto = 4 * 1024 * 1024;
export const tiposFotoAceptados = ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";
export const anchoSalida = 480;
export const altoSalida = 640;
// Lado corto mínimo del recorte, en píxeles de la imagen original.
export const anchoMinimoRecorte = 120;

// Iniciales para el marcador sin foto: «Mateo Andrade» → «MA».
export function iniciales(nombres: string, apellidos: string): string {
  const primera = (texto: string) => texto.trim().charAt(0).toLocaleUpperCase("es");
  return `${primera(nombres)}${primera(apellidos)}` || "?";
}

export function rutaFoto(alumnoId: string, fotoId: string): string {
  return `${alumnoId}/${fotoId}.jpg`;
}
