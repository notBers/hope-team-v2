import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { detectarFormato, formatearTamano, leerArchivo, nombreVisible, rutaArchivo, tamanoMaximo } from "./archivo";

const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]);

describe("formato del archivo", () => {
  it("reconoce PDF, PNG y JPEG por su contenido", () => {
    expect(detectarFormato(pdf)).toEqual({ mime: "application/pdf", extension: "pdf" });
    expect(detectarFormato(png)).toEqual({ mime: "image/png", extension: "png" });
    expect(detectarFormato(jpg)).toEqual({ mime: "image/jpeg", extension: "jpg" });
  });

  it("rechaza HTML, SVG o archivos vacíos aunque digan ser PDF", () => {
    expect(detectarFormato(new TextEncoder().encode("<html><script>"))).toBeNull();
    expect(detectarFormato(new TextEncoder().encode("<svg xmlns="))).toBeNull();
    expect(detectarFormato(new Uint8Array())).toBeNull();
  });
});

describe("lectura del archivo subido", () => {
  it("acepta un PDF y conserva un nombre visible seguro", async () => {
    const documento = await PDFDocument.create();
    documento.addPage();
    const bytes = new Uint8Array(await documento.save());
    const leido = await leerArchivo(new File([bytes], "../../cédula\u0000 Lucía.pdf", { type: "text/html" }));
    expect(leido).toEqual({ datos: { bytes, formato: { mime: "application/pdf", extension: "pdf" }, nombre: "cédula Lucía.pdf" } });
  });

  it("rechaza archivos truncados aunque tengan una cabecera reconocible", async () => {
    for (const bytes of [pdf, png, jpg]) {
      expect(await leerArchivo(new File([bytes], "truncado"))).toEqual({
        error: "No pudimos leer el archivo. Sube un PDF o una imagen válida.",
      });
    }
  });

  it("explica cómo corregir un archivo ausente, vacío, pesado o de otro formato", async () => {
    expect(await leerArchivo(null)).toEqual({ error: "Elige un archivo." });
    expect(await leerArchivo(new File([], "vacio.pdf"))).toEqual({ error: "Elige un archivo." });
    const pesado = new Uint8Array(tamanoMaximo + 1);
    pesado.set(pdf);
    expect(await leerArchivo(new File([pesado], "grande.pdf"))).toEqual({ error: "El archivo pesa más de 4 MB. Sube una foto o un PDF más liviano." });
    expect(await leerArchivo(new File(["hola"], "nota.pdf", { type: "application/pdf" }))).toEqual({ error: "Sube el documento en PDF, JPG o PNG." });
  });
});

describe("ruta y presentación", () => {
  it("guarda el archivo en la carpeta del alumno con un nombre generado", () => {
    expect(rutaArchivo("a0000000-0000-4000-8000-0000000000a1", "11111111-1111-4111-8111-111111111111", { mime: "image/png", extension: "png" })).toBe(
      "a0000000-0000-4000-8000-0000000000a1/11111111-1111-4111-8111-111111111111.png",
    );
  });

  it("limita el nombre visible y le da un valor si queda vacío", () => {
    expect(nombreVisible("x".repeat(200))).toHaveLength(120);
    expect(nombreVisible("x".repeat(119) + "📄.pdf")).toBe("x".repeat(119) + "�");
    expect(nombreVisible("carpeta/")).toBe("documento");
  });

  it("muestra el tamaño en KB o MB", () => {
    expect(formatearTamano(300)).toBe("1 KB");
    expect(formatearTamano(2048)).toBe("2 KB");
    expect(formatearTamano(1.5 * 1024 * 1024)).toBe("1,5 MB");
  });
});
