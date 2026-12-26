// Bot de consultas en español. No guarda datos de la cuenta: en cada mensaje
// vuelve a pedir la identidad del número (contacto confirmado, cuenta activa,
// representante vigente y consentimiento) y solo entonces consulta.
// Fuera de alcance: inscripciones, comprobantes y chat con personas. Los
// adjuntos no se descargan.

import { formatMxn } from "../../shared/format-mxn";
import { textoDia, textoDiaCorto, textoHora } from "./tiempo";
import type { Boton, Mensaje } from "./tipos";

export type Consulta = "saldo" | "pagos" | "entrenamientos" | "eventos" | "pedidos" | "vouchers" | "metodos";
export type Identidad =
  | { estado: "ok"; contacto: string; familia: string; alumnos: { id: string; nombre: string }[] }
  | { estado: "desconocido" | "ambiguo" | "baja" | "sin_consentimiento" };
export type SesionBot = { menu: "inicio" | "elegir_alumno"; pendiente?: Consulta; expira_en?: string };

export interface DatosBot {
  identidad(telefono: string): Promise<Identidad>;
  consulta(telefono: string, tipo: Consulta, alumno: string | null): Promise<{ estado: string; datos?: unknown }>;
  verificarCodigo(telefono: string, codigo: string): Promise<string>;
  baja(telefono: string): Promise<number>;
  leerSesion(telefono: string): Promise<SesionBot | null>;
  guardarSesion(telefono: string, sesion: SesionBot, expira: Date): Promise<void>;
}

export type EntradaBot = { telefono: string; tipo: string; texto: string | null; respuestaId: string | null; ahora: Date };
export type Respuesta = { mensajes: Mensaje[]; identificado: Identidad | null; accion: string };

const consultasConAlumno: Consulta[] = ["entrenamientos", "eventos"];

export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[¿?¡!.,;:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const patronCodigo = /^hope[\s-]*(\d{6})$/;

type Orden = Consulta | "menu" | "ayuda" | "baja" | "volver" | { alumno: string } | null;

const palabras: [RegExp, Exclude<Orden, null | { alumno: string }>][] = [
  [/^(baja|stop|parar|darme de baja|dar de baja|no quiero mensajes|cancelar suscripcion)$/, "baja"],
  [/^(hola|buenas|buenos dias|buenas tardes|buenas noches|menu|inicio|empezar)$/, "menu"],
  [/^(volver|atras|regresar)$/, "volver"],
  [/^(ayuda|help|opciones)$/, "ayuda"],
  [/^(1|saldo|deuda|cuanto debo|mi saldo)$/, "saldo"],
  [/^(2|pagos?|mis pagos|pagos recientes)$/, "pagos"],
  [/^(3|entrenamientos?|entrenos?|practicas?)$/, "entrenamientos"],
  [/^(4|eventos?|proximos eventos|carreras?|rodadas?|competencias?)$/, "eventos"],
  [/^(5|pedidos?|tienda|mi pedido)$/, "pedidos"],
  [/^(6|vouchers?|taller|mi bici|mi bicicleta)$/, "vouchers"],
  [/^(7|metodos?( de pago)?|como pago|como pagar|pagar|transferencia|cuenta bancaria)$/, "metodos"],
];

const idsValidos = new Set(["menu", "ayuda", "baja", "volver", "saldo", "pagos", "entrenamientos", "eventos", "pedidos", "vouchers", "metodos"]);

export function interpretar(texto: string | null, respuestaId: string | null): Orden {
  if (respuestaId) {
    if (respuestaId.startsWith("alumno:")) return { alumno: respuestaId.slice(7) };
    if (idsValidos.has(respuestaId)) return respuestaId as Orden;
  }
  const t = normalizar(texto ?? "");
  for (const [patron, orden] of palabras) if (patron.test(t)) return orden;
  return null;
}

const menuPrincipal: Mensaje = {
  tipo: "lista",
  texto: "Hola, soy el asistente de Hope Team. ¿Qué quieres consultar?",
  boton: "Ver opciones",
  filas: [
    { id: "saldo", titulo: "Saldo", descripcion: "Por cuenta: equipo y taller" },
    { id: "pagos", titulo: "Pagos recientes", descripcion: "Últimos pagos y su estado" },
    { id: "entrenamientos", titulo: "Entrenamientos" },
    { id: "eventos", titulo: "Eventos", descripcion: "Rodadas, carreras y más" },
    { id: "pedidos", titulo: "Pedidos de la tienda" },
    { id: "vouchers", titulo: "Taller", descripcion: "Tus bicis en servicio" },
    { id: "metodos", titulo: "Métodos de pago" },
    { id: "ayuda", titulo: "Ayuda" },
    { id: "baja", titulo: "Dejar de recibir", descripcion: "Da de baja este número" },
  ],
};

const volverMenu: Boton[] = [{ id: "menu", titulo: "Menú principal" }];

const ayuda: Mensaje = {
  tipo: "botones",
  texto:
    "Puedes escribir: saldo, pagos, entrenamientos, eventos, pedidos, taller, métodos, menú o volver. Escribe BAJA para no recibir más mensajes.\n\nPor aquí no se reciben comprobantes ni inscripciones: usa el portal. Este canal no tiene atención de personas.",
  botones: volverMenu,
};

const textos = {
  desconocido: "Este número no está vinculado a ninguna cuenta. Vincúlalo desde el portal, sección WhatsApp.",
  ambiguo: "Este número está vinculado a más de una cuenta. Por privacidad, consulta tus datos en el portal.",
  baja: "Este número está dado de baja. Para volver a usarlo, vincúlalo de nuevo desde el portal.",
  sin_consentimiento: "Para hacer consultas por WhatsApp, actívalas en el portal, sección WhatsApp.",
  bajaHecha: "Listo: este número no recibirá más mensajes. Para volver, vincúlalo desde el portal.",
  adjunto: "No recibimos archivos por este medio. Para enviar comprobantes, usa el portal.",
  caducada: "Tu consulta anterior caducó.",
  noEntendi: "No entendí tu mensaje.",
};

const nombresConsulta: Record<Consulta, string> = {
  saldo: "Saldo",
  pagos: "Pagos",
  entrenamientos: "Entrenamientos",
  eventos: "Eventos",
  pedidos: "Pedidos",
  vouchers: "Taller",
  metodos: "Métodos de pago",
};

const textoEstadoPago: Record<string, string> = { validado: "validado", en_revision: "en revisión", observado: "observado", vinculado: "comprobante de otro pago" };
const textoEstadoVoucher: Record<string, string> = {
  solicitado: "solicitado",
  en_revision: "en revisión",
  cotizado: "cotizado, espera tu autorización",
  aprobado: "aprobado",
  en_proceso: "en proceso",
  listo: "listo para recoger",
};

export type SaldoArea = { area: string; pendiente: number; a_favor: number; proximo_vencimiento: string | null; vencidos: number };

// El saldo nunca se suma: un mensaje por cada cuenta.
export function textoSaldo(s: SaldoArea): string {
  const lineas = [`${s.area}:`, `• Pendiente: ${formatMxn(s.pendiente)}`, `• Saldo a favor: ${formatMxn(s.a_favor)}`];
  if (s.vencidos > 0) lineas.push(`• Cargos vencidos: ${s.vencidos}`);
  if (s.proximo_vencimiento) lineas.push(`• Próximo vencimiento: ${textoDia(s.proximo_vencimiento)}`);
  if (s.pendiente === 0) lineas.push("No tienes pagos pendientes.");
  return lineas.join("\n");
}

export function formatearConsulta(tipo: Consulta, datos: unknown, alumno: string | null): string {
  const quien = alumno ? ` de ${alumno}` : "";
  switch (tipo) {
    case "saldo":
      return (datos as SaldoArea[]).map(textoSaldo).join("\n\n");
    case "pagos": {
      const pagos = datos as { area: string; fecha: string; importe: number; estado: string; recibo: number | null }[];
      if (pagos.length === 0) return "No hay pagos registrados.";
      return ["Pagos recientes:", ...pagos.map((p) => `• ${textoDia(p.fecha)} · ${p.area} · ${formatMxn(p.importe)} · ${textoEstadoPago[p.estado] ?? p.estado}${p.recibo ? ` · recibo ${p.recibo}` : ""}`)].join("\n");
    }
    case "entrenamientos":
    case "eventos": {
      const sesiones = datos as { inicio: string; titulo: string | null; lugar: string | null; estado: string }[];
      if (sesiones.length === 0) return `No hay ${tipo}${quien} en los próximos 30 días.`;
      return [
        `Próximos ${tipo}${quien}:`,
        ...sesiones.map((s) => `• ${textoDiaCorto(s.inicio)}, ${textoHora(s.inicio)}${s.titulo ? ` · ${s.titulo}` : ""}${s.lugar ? ` · ${s.lugar}` : ""}${s.estado === "cancelada" ? " · cancelado" : ""}`),
      ].join("\n");
    }
    case "metodos":
      return `Métodos de pago:\n${String(datos)}`;
    case "pedidos": {
      const pedidos = datos as { numero: number; total: number }[];
      if (pedidos.length === 0) return "No tienes pedidos por recoger.";
      return ["Pedidos en curso (se recogen en el taller):", ...pedidos.map((p) => `• Pedido n.º ${p.numero} · ${formatMxn(p.total)}`)].join("\n");
    }
    case "vouchers": {
      const vouchers = datos as { numero: number; titulo: string; estado: string }[];
      if (vouchers.length === 0) return "No tienes trabajos abiertos en el taller.";
      return ["En el taller:", ...vouchers.map((v) => `• Voucher n.º ${v.numero} · ${v.titulo} · ${textoEstadoVoucher[v.estado] ?? v.estado}`)].join("\n");
    }
  }
}

function eleccionAlumno(tipo: Consulta, alumnos: { id: string; nombre: string }[]): Mensaje {
  const texto = `${nombresConsulta[tipo]}: ¿de quién?`;
  if (alumnos.length <= 3) return { tipo: "botones", texto, botones: alumnos.map((a) => ({ id: `alumno:${a.id}`, titulo: a.nombre })) };
  return { tipo: "lista", texto, boton: "Elegir", filas: [...alumnos.slice(0, 9).map((a) => ({ id: `alumno:${a.id}`, titulo: a.nombre })), { id: "volver", titulo: "Volver" }] };
}

export async function responder(entrada: EntradaBot, datos: DatosBot, opciones: { sesionMinutos: number }): Promise<Respuesta> {
  const { telefono, ahora } = entrada;
  const expira = new Date(ahora.getTime() + opciones.sesionMinutos * 60_000);
  const texto = normalizar(entrada.texto ?? "");

  // 1. Código de vínculo: funciona aunque el número aún no esté vinculado.
  const codigo = patronCodigo.exec(texto)?.[1];
  if (codigo && entrada.tipo === "text") {
    const r = await datos.verificarCodigo(telefono, codigo);
    const mensaje =
      r === "verificado"
        ? "Listo: este número quedó vinculado a tu cuenta. Escribe MENÚ para ver las consultas disponibles."
        : r === "vencido"
          ? "El código venció. Pide uno nuevo en el portal."
          : "No pudimos validar el código. Revísalo en el portal.";
    return { mensajes: [{ tipo: "texto", texto: mensaje }], identificado: null, accion: `codigo_${r}` };
  }

  // 2. Adjuntos: no se descargan.
  if (!["text", "interactive", "button"].includes(entrada.tipo)) {
    return { mensajes: [{ tipo: "texto", texto: textos.adjunto }], identificado: null, accion: "adjunto" };
  }

  const orden = interpretar(entrada.texto, entrada.respuestaId);

  // 3. Baja inmediata: misma respuesta, esté o no vinculado (no revela nada).
  if (orden === "baja") {
    await datos.baja(telefono);
    return { mensajes: [{ tipo: "texto", texto: textos.bajaHecha }], identificado: null, accion: "baja" };
  }

  // 4. Identidad en cada mensaje.
  const identidad = await datos.identidad(telefono);
  if (identidad.estado !== "ok") {
    return { mensajes: [{ tipo: "texto", texto: textos[identidad.estado] }], identificado: identidad, accion: identidad.estado };
  }

  let sesion = await datos.leerSesion(telefono);
  let aviso: string | null = null;
  if (sesion?.expira_en && new Date(sesion.expira_en) <= ahora) {
    if (sesion.menu !== "inicio") aviso = textos.caducada;
    sesion = null;
  }
  sesion = sesion ?? { menu: "inicio" };

  const guardar = (s: SesionBot) => datos.guardarSesion(telefono, { menu: s.menu, pendiente: s.pendiente }, expira);
  const con = (mensajes: Mensaje[]): Mensaje[] => (aviso ? [{ tipo: "texto", texto: aviso }, ...mensajes] : mensajes);

  if (orden === null) {
    await guardar({ menu: "inicio" });
    return { mensajes: con([{ tipo: "texto", texto: textos.noEntendi }, menuPrincipal]), identificado: identidad, accion: "no_entendido" };
  }
  if (orden === "menu" || orden === "volver") {
    await guardar({ menu: "inicio" });
    return { mensajes: con([menuPrincipal]), identificado: identidad, accion: orden };
  }
  if (orden === "ayuda") {
    await guardar({ menu: "inicio" });
    return { mensajes: con([ayuda]), identificado: identidad, accion: "ayuda" };
  }

  let tipo: Consulta;
  let alumno: string | null = null;
  if (typeof orden === "object") {
    if (sesion.menu !== "elegir_alumno" || !sesion.pendiente) {
      await guardar({ menu: "inicio" });
      return { mensajes: con([menuPrincipal]), identificado: identidad, accion: "alumno_sin_consulta" };
    }
    if (!identidad.alumnos.some((a) => a.id === orden.alumno)) {
      return { mensajes: [{ tipo: "texto", texto: "Elige una opción de la lista." }, eleccionAlumno(sesion.pendiente, identidad.alumnos)], identificado: identidad, accion: "alumno_ajeno" };
    }
    tipo = sesion.pendiente;
    alumno = orden.alumno;
  } else {
    tipo = orden;
    if (consultasConAlumno.includes(tipo)) {
      if (identidad.alumnos.length === 0) {
        await guardar({ menu: "inicio" });
        return { mensajes: con([{ tipo: "botones", texto: "Tu cuenta no tiene riders inscritos en el equipo.", botones: volverMenu }]), identificado: identidad, accion: "sin_alumnos" };
      }
      if (identidad.alumnos.length > 1) {
        await guardar({ menu: "elegir_alumno", pendiente: tipo });
        return { mensajes: con([eleccionAlumno(tipo, identidad.alumnos)]), identificado: identidad, accion: "elegir_alumno" };
      }
      alumno = identidad.alumnos[0].id;
    }
  }

  const r = await datos.consulta(telefono, tipo, alumno);
  await guardar({ menu: "inicio" });
  if (r.estado !== "ok") {
    // La identidad cambió entre las dos llamadas: no se revela nada.
    const motivo = (r.estado in textos ? r.estado : "desconocido") as keyof typeof textos;
    return { mensajes: [{ tipo: "texto", texto: textos[motivo] ?? textos.desconocido }], identificado: identidad, accion: `consulta_${r.estado}` };
  }
  const nombre = alumno ? (identidad.alumnos.find((a) => a.id === alumno)?.nombre ?? null) : null;
  const botones: Boton[] = tipo === "saldo" ? [{ id: "metodos", titulo: "Métodos de pago" }, ...volverMenu] : volverMenu;
  const partes = tipo === "saldo" ? (r.datos as SaldoArea[]).map(textoSaldo) : [formatearConsulta(tipo, r.datos, nombre)];
  const mensajes: Mensaje[] = partes.map((texto, i) => (i === partes.length - 1 ? { tipo: "botones", texto, botones } : { tipo: "texto", texto }));
  return { mensajes: con(mensajes), identificado: identidad, accion: `consulta_${tipo}` };
}
