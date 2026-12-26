import sharp, { type Sharp } from "sharp";
import { describe, expect, it } from "vitest";
import { procesarFotoGaleria } from "./imagen";
import { leerCantidad, leerFiltroAlbum, rutasFoto, tamanoMaximoEntrada } from "./reglas";

async function imagen(ancho: number, alto: number, formato: "jpeg" | "png" | "webp", extra?: (s: Sharp) => Sharp) {
  let s = sharp({ create: { width: ancho, height: alto, channels: 3, background: { r: 181, g: 18, b: 27 } } });
  if (extra) s = extra(s);
  return new Uint8Array(await s.toFormat(formato).toBuffer());
}

const archivo = (bytes: Uint8Array, nombre = "foto.jpg") => new File([new Uint8Array(bytes)], nombre);

describe("validación de la foto", () => {
  it("rechaza contenido que no es JPEG, PNG o WebP aunque el nombre diga .jpg", async () => {
    for (const texto of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "<html><script>", "%PDF-1.4", "GIF89a"]) {
      expect(await procesarFotoGaleria(archivo(new TextEncoder().encode(texto)))).toEqual({ error: "El archivo no es una foto JPG, PNG o WebP." });
    }
  });

  it("rechaza una foto vacía, de más de 10 MB, truncada, animada, enorme en píxeles o pequeña", async () => {
    expect(await procesarFotoGaleria(null)).toEqual({ error: "Elige una foto." });
    expect(await procesarFotoGaleria(archivo(new Uint8Array(tamanoMaximoEntrada + 1)))).toEqual({ error: "La foto pesa más de 10 MB." });
    const jpeg = await imagen(800, 600, "jpeg");
    expect(await procesarFotoGaleria(archivo(jpeg.slice(0, 300)))).toEqual({ error: "No pudimos leer la foto." });

    const cuadro = (color: string) => sharp({ create: { width: 300, height: 300, channels: 3, background: color } }).png().toBuffer();
    const animada = new Uint8Array(await sharp([await cuadro("white"), await cuadro("black")], { join: { animated: true } }).webp().toBuffer());
    expect(await procesarFotoGaleria(archivo(animada))).toEqual({ error: "La foto tiene animación. Sube una imagen fija." });

    // 8000 × 8000 = 64 MP comprimidos en pocos KB.
    expect(await procesarFotoGaleria(archivo(await imagen(8000, 8000, "png")))).toEqual({ error: "No pudimos leer la foto." });
    expect(await procesarFotoGaleria(archivo(await imagen(640, 150, "png")))).toEqual({
      error: "La foto es muy pequeña: el lado corto debe tener al menos 200 px.",
    });
  });
});

describe("salida", () => {
  it("reduce a 2048 px sin ampliar, crea una miniatura cuadrada y aplica la orientación", async () => {
    const grande = await procesarFotoGaleria(archivo(await imagen(4000, 3000, "png")));
    if ("error" in grande) throw new Error(grande.error);
    expect([grande.foto.ancho, grande.foto.alto]).toEqual([2048, 1536]);
    expect(await sharp(grande.foto.miniatura).metadata()).toMatchObject({ format: "jpeg", width: 480, height: 480 });

    const pequena = await procesarFotoGaleria(archivo(await imagen(900, 600, "webp")));
    if ("error" in pequena) throw new Error(pequena.error);
    expect([pequena.foto.ancho, pequena.foto.alto]).toEqual([900, 600]);

    // Orientación 6: la foto se guardó girada; la salida queda vertical.
    const girada = await procesarFotoGaleria(archivo(await imagen(1200, 800, "jpeg", (s) => s.withMetadata({ orientation: 6 }))));
    if ("error" in girada) throw new Error(girada.error);
    expect([girada.foto.ancho, girada.foto.alto]).toEqual([800, 1200]);
  });

  it("elimina EXIF, ubicación GPS y perfiles de la imagen grande y de la miniatura", async () => {
    const conDatos = await imagen(1600, 1200, "jpeg", (s) =>
      s.withExifMerge({
        IFD0: { Make: "Camara de prueba", Model: "Modelo X", Copyright: "Ficticio" },
        IFD3: { GPSLatitudeRef: "S", GPSLatitude: "0/1 13/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "78/1 31/1 0/1" },
      }).withIccProfile("srgb"),
    );
    const entrada = await sharp(conDatos).metadata();
    expect(entrada.exif).toBeDefined();
    expect(Buffer.from(entrada.exif!).toString("latin1")).toContain("Camara de prueba");

    const resultado = await procesarFotoGaleria(archivo(conDatos));
    if ("error" in resultado) throw new Error(resultado.error);
    for (const salida of [resultado.foto.grande, resultado.foto.miniatura]) {
      const datos = await sharp(salida).metadata();
      expect(datos.exif).toBeUndefined();
      expect(datos.icc).toBeUndefined();
      expect(datos.xmp).toBeUndefined();
      expect(datos.iptc).toBeUndefined();
      const texto = Buffer.from(salida).toString("latin1");
      expect(texto).not.toContain("Camara de prueba");
      expect(texto).not.toContain("GPS");
    }
  });
});

describe("reglas", () => {
  it("arma las rutas del bucket por álbum y foto", () => {
    expect(rutasFoto("a", "b")).toEqual({ grande: "a/b.jpg", miniatura: "a/b-m.jpg" });
  });

  it("lee el filtro y la cantidad a mostrar", () => {
    expect(leerFiltroAlbum("publicado")).toBe("publicado");
    expect(leerFiltroAlbum("otro")).toBe("activos");
    expect(leerCantidad(undefined, 24, 300)).toBe(24);
    expect(leerCantidad("48", 24, 300)).toBe(48);
    expect(leerCantidad("50", 24, 300)).toBe(72);
    expect(leerCantidad("0", 24, 300)).toBe(24);
    expect(leerCantidad("9999", 24, 300)).toBe(300);
    expect(leerCantidad("-1", 24, 300)).toBe(24);
    expect(leerCantidad(["48"], 24, 300)).toBe(24);
  });
});
