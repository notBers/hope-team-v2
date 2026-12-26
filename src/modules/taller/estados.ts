import type { Detalle, Estado, Linea, Presupuesto, Resumen, Rol, TipoLinea } from "./tipos";

export type { Estado };

// Lógica del taller sin base ni React: etapas, siguiente paso, totales y textos.
// La base es quien manda en cada transición; esto solo decide qué ofrecer.

export const etapas = ["solicitado", "en_revision", "cotizado", "aprobado", "en_proceso", "listo", "entregado"] as const;

export const textoEstado: Record<Estado, string> = {
  solicitado: "Solicitado",
  en_revision: "En revisión",
  cotizado: "Cotizado",
  aprobado: "Aprobado",
  en_proceso: "En proceso",
  listo: "Lista",
  entregado: "Entregada",
  cancelado: "Cancelado",
};

export const tonoEstado: Record<Estado, "ok" | "alerta" | "peligro" | "oro" | "acero"> = {
  solicitado: "alerta",
  en_revision: "acero",
  cotizado: "oro",
  aprobado: "acero",
  en_proceso: "acero",
  listo: "ok",
  entregado: "ok",
  cancelado: "peligro",
};

// Pestañas del tablero: mismos grupos que `vouchers_visibles`.
export const grupos = [
  { valor: "activos", texto: "Activos", estados: ["solicitado", "en_revision", "cotizado", "aprobado", "en_proceso", "listo"] },
  { valor: "sin_abrir", texto: "Sin abrir", estados: ["solicitado"] },
  { valor: "revision", texto: "Revisión", estados: ["en_revision", "cotizado"] },
  { valor: "trabajo", texto: "En trabajo", estados: ["aprobado", "en_proceso"] },
  { valor: "listos", texto: "Listas", estados: ["listo"] },
  { valor: "historial", texto: "Historial", estados: ["entregado", "cancelado"] },
] as const satisfies readonly { valor: string; texto: string; estados: readonly Estado[] }[];

export type Grupo = (typeof grupos)[number]["valor"];

export function leerGrupo(valor: string | undefined): Grupo {
  return grupos.find((g) => g.valor === valor)?.valor ?? "activos";
}

export function contarGrupo(porEstado: Partial<Record<Estado, number>>, grupo: Grupo): number {
  return grupos.find((g) => g.valor === grupo)!.estados.reduce((s, e) => s + (porEstado[e as Estado] ?? 0), 0);
}

export const abierto = (estado: Estado) => estado !== "entregado" && estado !== "cancelado";

// Una fecha prometida solo se incumple mientras la bici no está lista.
export function atrasado(v: Pick<Resumen, "estado" | "prometido_para">, hoy: string): boolean {
  return v.prometido_para !== null && v.prometido_para < hoy && abierto(v.estado) && v.estado !== "listo";
}

// Urgencia del mecánico: atrasadas, luego lo que puede avanzar, después lo que espera a alguien.
export function ordenarPorUrgencia<T extends Pick<Resumen, "estado" | "prometido_para" | "numero">>(filas: T[], hoy: string): T[] {
  const peso: Record<Estado, number> = { en_proceso: 0, aprobado: 1, en_revision: 2, solicitado: 3, cotizado: 4, listo: 5, entregado: 6, cancelado: 7 };
  const grupo = (v: T) => (atrasado(v, hoy) ? 0 : v.estado === "cotizado" ? 2 : v.estado === "listo" ? 3 : 1);
  return [...filas].sort(
    (a, b) =>
      grupo(a) - grupo(b) ||
      (a.prometido_para ?? "9999").localeCompare(b.prometido_para ?? "9999") ||
      peso[a.estado] - peso[b.estado] ||
      a.numero - b.numero,
  );
}

// Transiciones directas que admite `taller_cambiar_estado`.
export function puedeCambiar(de: Estado, a: Estado): boolean {
  const validas: [Estado, Estado][] = [
    ["solicitado", "en_revision"],
    ["aprobado", "en_proceso"],
    ["en_proceso", "listo"],
    ["listo", "en_proceso"],
  ];
  return validas.some(([x, y]) => x === de && y === a);
}

export const presupuestoEnviado = (ps: Presupuesto[]) => ps.find((p) => p.estado === "enviado") ?? null;
export const presupuestoAprobado = (ps: Presupuesto[]) => ps.find((p) => p.estado === "aprobado") ?? null;
// Con qué empieza el editor: el más reciente que no quedó descartado, o el último.
export function presupuestoBase(ps: Presupuesto[]): Presupuesto | null {
  const ordenados = [...ps].sort((a, b) => b.numero - a.numero);
  return ordenados.find((p) => p.estado !== "sustituido") ?? ordenados[0] ?? null;
}

export const puedePresupuestar = (estado: Estado) => ["en_revision", "cotizado", "aprobado", "en_proceso"].includes(estado);
export const puedeCancelarCliente = (estado: Estado) => ["solicitado", "en_revision", "cotizado"].includes(estado);
export const clientePuedeSubirFotos = (estado: Estado) => estado === "solicitado" || estado === "en_revision";

export type Paso =
  | "abrir"
  | "presupuestar"
  | "diagnosticar"
  | "responder"
  | "empezar"
  | "terminar"
  | "entregar"
  | "esperar"
  | "pagar"
  | "cerrado";

export type SiguientePaso = { paso: Paso; titulo: string; detalle: string };

type ParaPaso = Pick<Detalle, "estado" | "presupuestos" | "puede_cotizar" | "dinero" | "mecanico_id">;

export function siguientePaso(v: ParaPaso, rol: Rol): SiguientePaso {
  const p = (paso: Paso, titulo: string, detalle: string) => ({ paso, titulo, detalle });
  const enviado = presupuestoEnviado(v.presupuestos);
  const rechazado = [...v.presupuestos].sort((a, b) => b.numero - a.numero)[0]?.estado === "rechazado";
  const debe = v.dinero?.pendiente_centavos ?? 0;

  if (v.estado === "cancelado") return p("cerrado", "Trabajo cancelado", "Ya no hay nada pendiente en este voucher.");
  if (v.estado === "entregado") {
    if (rol !== "mecanico" && debe > 0) return p("pagar", "Entregada con saldo pendiente", "Falta liquidar este trabajo.");
    return p("cerrado", "Bici entregada", "El trabajo quedó cerrado.");
  }

  // Un cambio de presupuesto pide respuesta aunque el trabajo ya esté en marcha.
  if (enviado && v.estado !== "cotizado") {
    if (rol === "familia") return p("responder", "Aprueba el cambio de presupuesto", "El taller propone ajustar lo que ya habías autorizado.");
    if (rol === "admin") return p("responder", "Falta la respuesta al cambio", "El cliente debe autorizar el cambio antes de dar la bici por lista.");
  }

  switch (v.estado) {
    case "solicitado":
      if (rol === "familia") return p("esperar", "El taller va a revisar tu bici", "Te avisamos aquí cuando tengas presupuesto.");
      return p("abrir", "Abre la revisión", rol === "admin" && !v.mecanico_id ? "Recibe la bici, asigna mecánico y empieza a revisarla." : "Empieza a revisar la bici.");
    case "en_revision":
      if (rol === "familia")
        return rechazado
          ? p("esperar", "El taller está ajustando el presupuesto", "Recibió tu respuesta y preparará uno nuevo.")
          : p("esperar", "Están revisando tu bici", "Aún no tienes que hacer nada.");
      if (rol === "mecanico" && !v.puede_cotizar)
        return p("diagnosticar", "Anota el diagnóstico", "La administración arma y envía el presupuesto.");
      return rechazado
        ? p("presupuestar", "El cliente no aceptó el presupuesto", "Ajusta los conceptos y vuelve a enviarlo, o cancela el trabajo.")
        : p("presupuestar", "Diagnostica y cotiza", "Escribe el diagnóstico, agrega conceptos y envíalo al cliente.");
    case "cotizado":
      if (rol === "familia") return p("responder", "Aprueba tu presupuesto", "El taller no empieza hasta que lo autorices.");
      if (rol === "admin") return p("responder", "Esperando al cliente", "Si autoriza en el mostrador o por teléfono, regístralo aquí.");
      return p("esperar", "Esperando autorización", "No empieces hasta que el cliente apruebe.");
    case "aprobado":
      if (rol === "familia") return p(debe > 0 ? "pagar" : "esperar", "Presupuesto aprobado", "Tu bici está en la fila de trabajo.");
      return p("empezar", "Empieza el trabajo", "El presupuesto está autorizado.");
    case "en_proceso":
      if (rol === "familia") return p(debe > 0 ? "pagar" : "esperar", "Están trabajando en tu bici", "Te avisamos cuando esté lista.");
      return p("terminar", "Marca la bici como lista", "Cuando termines y la pruebes.");
    case "listo":
      if (rol === "familia") return p(debe > 0 ? "pagar" : "esperar", "Tu bici está lista", "Pasa por ella al taller.");
      if (rol === "admin") return p("entregar", "Entrega la bici", debe > 0 ? "Hay saldo pendiente: cobra o anota quién autoriza la entrega." : "Sin adeudos.");
      return p("esperar", "Lista para entregar", "El mostrador la entrega al cliente.");
  }
}

// ─── Dinero ────────────────────────────────────────────────────────────────
// Solo para la vista previa del editor; el total que vale lo calcula la base.

export type Concepto = { tipo: TipoLinea; descripcion: string; variante_id: string | null; cantidad: number; precio_centavos: number };

export function totalConceptos(lineas: Pick<Concepto, "cantidad" | "precio_centavos">[]): number {
  return lineas.reduce((s, l) => s + l.cantidad * l.precio_centavos, 0);
}

export function totalPorTipo(lineas: Pick<Concepto, "tipo" | "cantidad" | "precio_centavos">[], tipo: TipoLinea): number {
  return totalConceptos(lineas.filter((l) => l.tipo === tipo));
}

// Pesos escritos a mano ("1,250.50", "$ 80") a centavos enteros, sin flotantes.
export function leerPesos(texto: string): number | null {
  const limpio = texto.replace(/[$\s]/g, "").replace(/,(?=\d{3}(\D|$))/g, "");
  const partes = /^(\d{1,6})(?:\.(\d{0,2}))?$/.exec(limpio);
  if (!partes) return null;
  return Number(partes[1]) * 100 + Number((partes[2] ?? "").padEnd(2, "0"));
}

export function textoPesos(centavos: number): string {
  const resto = centavos % 100;
  return resto === 0 ? String(centavos / 100) : `${Math.floor(centavos / 100)}.${String(resto).padStart(2, "0")}`;
}

export type Cambio = {
  tipo: "nuevo" | "quitado" | "cambiado" | "igual";
  descripcion: string;
  antes: Linea | null;
  ahora: Linea | null;
};

// Compara el presupuesto aprobado con el que se propone, concepto por concepto.
export function compararPresupuestos(aprobado: Linea[], propuesto: Linea[]): Cambio[] {
  const clave = (l: Linea) => `${l.tipo}|${l.variante_id ?? l.descripcion.trim().toLowerCase()}`;
  const pendientes = [...aprobado];
  const cambios: Cambio[] = propuesto.map((ahora) => {
    const i = pendientes.findIndex((a) => clave(a) === clave(ahora));
    if (i < 0) return { tipo: "nuevo", descripcion: ahora.descripcion, antes: null, ahora };
    const [antes] = pendientes.splice(i, 1);
    const igual = antes.cantidad === ahora.cantidad && antes.precio_centavos === ahora.precio_centavos;
    return { tipo: igual ? "igual" : "cambiado", descripcion: ahora.descripcion, antes, ahora };
  });
  return [...cambios, ...pendientes.map((antes): Cambio => ({ tipo: "quitado", descripcion: antes.descripcion, antes, ahora: null }))];
}

// ─── Textos ────────────────────────────────────────────────────────────────

export const textoTipoTrabajo: Record<string, string> = { mecanico: "Mecánica", servicio_especial: "Servicio especial", producto: "Producto", otro: "Otro" };
export const textoTipoBici: Record<string, string> = { xc: "XC", trail: "Trail", enduro: "Enduro", dh: "Downhill", dirt: "Dirt", electrica: "Eléctrica", infantil: "Infantil", otra: "Otra" };
export const textoTipoLinea: Record<TipoLinea, string> = { mano_obra: "Mano de obra", refaccion: "Refacciones" };
export const textoMomento = { solicitud: "Al solicitar", recepcion: "Recepción", diagnostico: "Diagnóstico", trabajo: "Trabajo", entrega: "Entrega" } as const;
export const textoPresupuesto = { borrador: "Borrador", enviado: "Por aprobar", aprobado: "Aprobado", rechazado: "No aceptado", sustituido: "Sustituido" } as const;
export const textoRolAutor = { mecanico: "Mecánico", taller: "Taller", cliente: "Cliente" } as const;

// Mismo formato que los pedidos (P-000042).
export const numeroVoucher = (numero: number) => `V-${String(numero).padStart(6, "0")}`;

export function nombreBici(b: { marca: string; modelo: string } | null): string {
  return b ? `${b.marca} ${b.modelo}` : "Sin bicicleta";
}

export function fichaBici(b: { tipo: string; anio: number | null; talla: string | null; rodada: string | null; color: string | null }): string {
  return [textoTipoBici[b.tipo] ?? b.tipo, b.anio, b.talla && `Talla ${b.talla}`, b.rodada && `Rodada ${b.rodada}`, b.color].filter(Boolean).join(" · ");
}

const zona = "America/Mexico_City";
const dia = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const momento = new Intl.DateTimeFormat("es-MX", { timeZone: zona, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export const formatearDiaCorto = (fecha: string) => dia.format(new Date(`${fecha}T00:00:00Z`));
export const formatearMomento = (iso: string) => momento.format(new Date(iso));
