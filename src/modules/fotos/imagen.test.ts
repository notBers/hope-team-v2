import sharp, { type Sharp } from "sharp";
import { describe, expect, it } from "vitest";
import { detectarFormatoFoto, leerRecorte, procesarFoto, rectanguloRecorte } from "./imagen";
import { iniciales, rutaFoto, tamanoMaximoFoto } from "./reglas";

async function imagen(ancho: number, alto: number, formato: "jpeg" | "png" | "webp", extra?: (s: Sharp) => Sharp) {
  let s = sharp({ create: { width: ancho, height: alto, channels: 3, background: { r: 181, g: 18, b: 27 } } });
  if (extra) s = extra(s);
  return new Uint8Array(await s.toFormat(formato).toBuffer());
}

const archivo = (bytes: Uint8Array, nombre = "foto.jpg") => new File([new Uint8Array(bytes)], nombre);

describe("formato de la foto", () => {
  it("reconoce JPEG, PNG y WebP por su contenido", async () => {
    expect(detectarFormatoFoto(await imagen(10, 10, "jpeg"))).toBe("jpeg");
    expect(detectarFormatoFoto(await imagen(10, 10, "png"))).toBe("png");
    expect(detectarFormatoFoto(await imagen(10, 10, "webp"))).toBe("webp");
  });

  it("rechaza SVG, HTML, PDF y GIF aunque el nombre diga .jpg", async () => {
    for (const texto of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "<html><script>", "%PDF-1.4", "GIF89a"]) {
      expect(await procesarFoto(archivo(new TextEncoder().encode(texto)), null)).toEqual({ error: "Sube la foto en JPG, PNG o WebP." });
    }
  });

  it("rechaza una imagen truncada, una animada, una enorme en píxeles o demasiado pequeña", async () => {
    const jpeg = await imagen(400, 600, "jpeg");
    expect(await procesarFoto(archivo(jpeg.slice(0, 200)), null)).toEqual({ error: "No pudimos leer la foto. Elige otra imagen." });

    const cuadro = (color: string) => sharp({ create: { width: 200, height: 200, channels: 3, background: color } }).png().toBuffer();
    const animada = new Uint8Array(await sharp([await cuadro("white"), await cuadro("black")], { join: { animated: true } }).webp().toBuffer());
    expect(await procesarFoto(archivo(animada), null)).toEqual({ error: "Sube una foto fija, sin animación." });

    // 8000 × 8000 = 64 MP comprimidos en pocos KB.
    const gigante = await imagen(8000, 8000, "png");
    expect(gigante.byteLength).toBeLessThan(tamanoMaximoFoto);
    expect(await procesarFoto(archivo(gigante), null)).toEqual({ error: "No pudimos leer la foto. Elige otra imagen." });

    expect(await procesarFoto(archivo(await imagen(100, 120, "png")), null)).toEqual({
      error: "La foto o el recorte es muy pequeño. Usa una imagen más grande o amplía el recorte.",
    });
  });

  it("explica una foto ausente o de más de 4 MB", async () => {
    expect(await procesarFoto(null, null)).toEqual({ error: "Elige una foto." });
    expect(await procesarFoto(archivo(new Uint8Array()), null)).toEqual({ error: "Elige una foto." });
    expect(await procesarFoto(archivo(new Uint8Array(tamanoMaximoFoto + 1)), null)).toEqual({ error: "La foto pesa más de 4 MB. Elige una más liviana." });
  });
});

describe("recorte y salida", () => {
  it("recorta 3:4 centrado sin recorte elegido y dentro de la imagen con uno elegido", () => {
    expect(rectanguloRecorte(1200, 900, null)).toEqual({ left: 263, top: 0, width: 675, height: 900 });
    expect(rectanguloRecorte(600, 1200, null)).toEqual({ left: 0, top: 200, width: 600, height: 800 });
    expect(rectanguloRecorte(1200, 900, { x: 0.5, y: 0, ancho: 0.5, alto: 1 })).toEqual({ left: 600, top: 50, width: 600, height: 800 });
    // Un recorte fuera de rango se ignora.
    expect(rectanguloRecorte(1200, 900, { x: 0.8, y: 0, ancho: 0.5, alto: 1 })).toEqual({ left: 263, top: 0, width: 675, height: 900 });
  });

  it("lee el recorte del formulario solo si llegan los cuatro números", () => {
    const form = new FormData();
    form.set("recorte_x", "0.1");
    form.set("recorte_y", "0.2");
    form.set("recorte_ancho", "0.5");
    expect(leerRecorte(form)).toBeNull();
    form.set("recorte_alto", "0.6");
    expect(leerRecorte(form)).toEqual({ x: 0.1, y: 0.2, ancho: 0.5, alto: 0.6 });
    form.set("recorte_alto", "abc");
    expect(leerRecorte(form)).toBeNull();
  });

  it("guarda un JPEG 3:4 de hasta 480 × 640 sin EXIF ni ubicación, con la orientación aplicada", async () => {
    // Foto 1600 × 1200 guardada de lado (orientación 6) con datos GPS y de cámara.
    const conDatos = await imagen(1600, 1200, "jpeg", (s) =>
      s.withMetadata({ orientation: 6 }).withExifMerge({
        IFD0: { Make: "Camara de prueba", Model: "Modelo ficticio" },
        IFD3: { GPSLatitudeRef: "S", GPSLatitude: "0/1 13/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "78/1 21/1 0/1" },
      }),
    );
    const original = await sharp(conDatos).metadata();
    expect(original.exif).toBeDefined();
    expect(original.orientation).toBe(6);

    const resultado = await procesarFoto(archivo(conDatos), null);
    if ("error" in resultado) throw new Error(resultado.error);
    expect(resultado.foto).toMatchObject({ ancho: 480, alto: 640 });
    const salida = await sharp(resultado.foto.bytes).metadata();
    expect(salida).toMatchObject({ format: "jpeg", width: 480, height: 640 });
    expect(salida.exif).toBeUndefined();
    expect(salida.icc).toBeUndefined();
    expect(salida.xmp).toBeUndefined();
    expect(salida.orientation).toBeUndefined();
    expect(Buffer.from(resultado.foto.bytes).includes("Camara de prueba")).toBe(false);
  });

  it("no amplía un recorte pequeño y aplana la transparencia en blanco", async () => {
    const png = new Uint8Array(
      await sharp({ create: { width: 300, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer(),
    );
    const resultado = await procesarFoto(archivo(png, "foto.png"), null);
    if ("error" in resultado) throw new Error(resultado.error);
    expect(resultado.foto).toMatchObject({ ancho: 225, alto: 300 });
    const { dominant } = await sharp(resultado.foto.bytes).stats();
    expect(dominant.r).toBeGreaterThan(240);
  });
});

describe("ruta e iniciales", () => {
  it("guarda la foto en la carpeta del alumno con un identificador nuevo", () => {
    expect(rutaFoto("a0000000-0000-4000-8000-0000000000a1", "99000000-0000-4000-8000-000000000001")).toBe(
      "a0000000-0000-4000-8000-0000000000a1/99000000-0000-4000-8000-000000000001.jpg",
    );
  });

  it("muestra las iniciales del nombre y del apellido", () => {
    expect(iniciales("Lucía", "Andrade")).toBe("LA");
    expect(iniciales(" éva", "ñandú")).toBe("ÉÑ");
  });
});
