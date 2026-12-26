import { construirRuta } from "../../../shared/listados";
import { diaEnMexico, horaEnMexico, nombreDia } from "./fechas";
import { textoTipo, type Tipo } from "./validacion";

// Enlace a un aviso precargado tras programar, cambiar o cancelar. No envía
// nada: la persona revisa el texto y publica.

export type Novedad = "programada" | "cambio" | "cancelada";

export function etiquetaSesion(s: { tipo: Tipo; titulo: string | null }): string {
  // «Rodada del sábado» ya dice que es una rodada.
  if (s.titulo?.toLowerCase().startsWith(textoTipo[s.tipo].toLowerCase())) return s.titulo;
  return s.titulo ? `${textoTipo[s.tipo]} · ${s.titulo}` : textoTipo[s.tipo];
}

export type SesionParaAviso = {
  tipo: Tipo;
  titulo: string | null;
  inicio: string;
  categoria_ids: string[];
  punto_encuentro: string | null;
  motivo_cancelacion: string | null;
};

const encabezados: Record<Novedad, string> = { programada: "Nueva actividad", cambio: "Cambio", cancelada: "Cancelación" };

export function rutaAviso(novedad: Novedad, s: SesionParaAviso, serie = false): string {
  const cuando = `${nombreDia(diaEnMexico(s.inicio))} a las ${horaEnMexico(s.inicio)}`;
  const nombre = etiquetaSesion(s);
  const lineas = [
    novedad === "cancelada"
      ? `Se cancela ${nombre} del ${cuando.toLowerCase()}${serie ? " y las fechas siguientes" : ""}.`
      : `${nombre}: ${cuando.toLowerCase()}${serie ? " (se repite; revisa el calendario)" : ""}.`,
  ];
  if (novedad === "cancelada" && s.motivo_cancelacion) lineas.push(`Motivo: ${s.motivo_cancelacion}`);
  if (novedad !== "cancelada" && s.punto_encuentro) lineas.push(`Punto de encuentro: ${s.punto_encuentro}`);
  return construirRuta("/admin/avisos/nuevo", {
    titulo: `${encabezados[novedad]}: ${nombre}`.slice(0, 120),
    texto: lineas.join("\n\n"),
    audiencia: s.categoria_ids.length === 1 ? `categoria:${s.categoria_ids[0]}` : "academia",
  });
}
