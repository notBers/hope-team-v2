import { createHash, timingSafeEqual } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { createPrivilegedSupabaseClient } from "../../../../shared/supabase/privileged";

// Sube las imágenes de muestra que la base de demostración ya referencia.
// Nunca existe en producción; fuera de ella, solo con DEMO_ACTIVA=1 y el secreto del programador; repetirlo es inocuo.
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const resumen = (t: string) => createHash("sha256").update(t).digest();
const comprobantes = ["comprobante-1.jpg", "comprobante-2.jpg"];
const taller = ["taller-1.jpg", "taller-2.jpg", "taller-3.jpg", "taller-4.jpg"];
const galeria = ["galeria-1.jpg", "galeria-2.jpg", "galeria-3.jpg", "galeria-4.jpg"];

export async function POST(peticion: Request) {
  if (process.env.DEMO_ACTIVA !== "1" || process.env.VERCEL_ENV === "production") return new Response(null, { status: 404 });
  const secreto = process.env.PROGRAMADOR_EMISION_SECRETO ?? "";
  const recibido = /^Bearer (.+)$/.exec(peticion.headers.get("authorization") ?? "")?.[1] ?? "";
  if (secreto.length < 32 || !timingSafeEqual(resumen(recibido), resumen(secreto))) return Response.json({ error: "No autorizado." }, { status: 401 });

  const supabase = createPrivilegedSupabaseClient();
  const consultas = await Promise.all([
    supabase.from("pagos").select("ruta").not("ruta", "is", null),
    supabase.from("voucher_fotos").select("ruta"),
    supabase.from("galeria_fotos").select("ruta, ruta_miniatura").order("ruta"),
    supabase.from("productos").select("id, imagen_ruta").not("imagen_ruta", "is", null),
    supabase.from("documento_versiones").select("ruta"),
    supabase.from("variantes").select("producto_id, sku"),
  ]);
  const fallo = consultas.find((c) => c.error);
  if (fallo) return Response.json({ error: "No se pudieron leer los registros." }, { status: 500 });
  const [pagos, fotos, imagenes, productos, documentos, variantes] = consultas;
  const muestraProducto = (id: string) => `productos/${(variantes.data?.find((v) => v.producto_id === id)?.sku ?? "").split("-")[1]?.toLowerCase()}.jpg`;
  const tareas: { cubo: string; ruta: string; muestra: string }[] = [
    ...(pagos.data ?? []).map((p, i) => ({ cubo: "comprobantes-pagos", ruta: p.ruta as string, muestra: comprobantes[i % comprobantes.length] })),
    ...(fotos.data ?? []).map((p, i) => ({ cubo: "taller", ruta: p.ruta as string, muestra: taller[i % taller.length] })),
    ...(imagenes.data ?? []).flatMap((p, i) => [p.ruta, p.ruta_miniatura].map((ruta) => ({ cubo: "galeria", ruta: ruta as string, muestra: galeria[i % galeria.length] }))),
    ...(productos.data ?? []).map((p) => ({ cubo: "tienda", ruta: p.imagen_ruta as string, muestra: muestraProducto(p.id as string) })),
    ...(documentos.data ?? []).map((p) => ({ cubo: "documentos-familias", ruta: p.ruta as string, muestra: "pdf" })),
  ];

  const origen = new URL(peticion.url).origin;
  const muestras = new Map<string, Uint8Array>([["pdf", await documento()]]);
  for (const nombre of new Set(tareas.map((t) => t.muestra)))
    if (!muestras.has(nombre)) {
      const r = await fetch(`${origen}/demo/${nombre}`);
      if (!r.ok) return Response.json({ error: `Falta la muestra ${nombre}.` }, { status: 500 });
      muestras.set(nombre, new Uint8Array(await r.arrayBuffer()));
    }

  let subidos = 0;
  const errores: string[] = [];
  for (let i = 0; i < tareas.length; i += 8)
    await Promise.all(
      tareas.slice(i, i + 8).map(async (t) => {
        const tipo = t.muestra === "pdf" ? "application/pdf" : "image/jpeg";
        const { error } = await supabase.storage.from(t.cubo).upload(t.ruta, muestras.get(t.muestra)!, { contentType: tipo, upsert: true });
        if (error) errores.push(`${t.cubo}: ${error.message}`);
        else subidos += 1;
      }),
    );
  return Response.json({ subidos, errores: errores.slice(0, 5) }, { status: errores.length ? 500 : 200 });
}

async function documento() {
  const pdf = await PDFDocument.create();
  const pagina = pdf.addPage([420, 560]);
  const letra = await pdf.embedFont(StandardFonts.HelveticaBold);
  pagina.drawText("DOCUMENTO DE DEMOSTRACIÓN", { x: 40, y: 480, size: 16, font: letra, color: rgb(0.1, 0.1, 0.1) });
  pagina.drawText("Hope Team. Sin datos personales ni validez.", { x: 40, y: 452, size: 11, font: letra, color: rgb(0.4, 0.4, 0.4) });
  return pdf.save();
}
