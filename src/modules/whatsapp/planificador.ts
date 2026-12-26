// Motor de reglas: a partir de los hechos (familias, contactos, cargos,
// agenda, pagos y pedidos) y una regla, calcula qué mensajes tocan en un
// intervalo y por qué se omiten los demás. Es puro: la cola real, la
// simulación de 30 días y el simulador aislado usan esta misma función.

import { formatMxn } from "../../shared/format-mxn";
import { desdeMexico, diasEntre, enMexico, siguienteHueco, sumarDias, sumarMeses, textoDia, textoHora } from "./tiempo";
import { finalidadDe, type Condicion, type Definicion, type Grupo, type Proposito } from "./tipos";

export type AlumnoHechos = { id: string; nombre: string; categoria: string | null; grupos: string[] };
export type ContactoHechos = { id: string; telefono: string; finalidades: string[] };
// en_pausa: un comprobante en revisión cubre el cargo y la política D037 pide
// no reclamarlo mientras tanto (privado.reclamo_en_pausa).
export type CargoHechos = { id: string; alumno: string | null; vence: string; saldo: number; en_pausa?: boolean };
export type PedidoHechos = { id: string; numero: number; total: number; confirmado_en: string };
export type PagoHechos = { id: string; estado: "validado" | "observado"; revisado_en: string; importe: number; recibo: number | null; fecha: string };
export type FamiliaHechos = {
  id: string;
  nombre: string;
  alumnos: AlumnoHechos[];
  contactos: ContactoHechos[];
  cargos: CargoHechos[];
  a_favor: number;
  pedidos: PedidoHechos[];
  pagos: PagoHechos[];
};
export type SesionHechos = {
  id: string;
  tipo: "partido" | "entrenamiento";
  grupo: string;
  titulo: string | null;
  inicio: string;
  estado: "programada" | "cancelada";
  version: number;
  actualizado_en: string;
  lugar: string | null;
  cambios: { accion: "modificar" | "cancelar"; en: string }[];
};
export type Hechos = { familias: FamiliaHechos[]; sesiones: SesionHechos[] };

export type ReglaPlan = {
  id: string;
  version: number;
  proposito: Proposito;
  definicion: Definicion;
  variables: string[]; // las de la plantilla, en orden
};

export type Candidato = {
  clave: string;
  regla: string;
  version: number;
  familia: string;
  familiaNombre: string;
  contacto: string;
  telefono: string;
  unidad: string;
  ocurrencia: string;
  programado_para: string;
  caduca_en: string;
  referencias: string[];
  referencia_inicio: string | null;
  ventana: { dias: number[]; hora_desde: string; hora_hasta: string; silencios: { desde: string; hasta: string }[] };
  variables: Record<string, string>;
};

export type Omision = {
  regla: string;
  version: number;
  familia: string;
  familiaNombre: string;
  contacto: string | null;
  unidad: string;
  ocurrencia: string;
  motivo: string;
};

export type Plan = { candidatos: Candidato[]; omisiones: Omision[] };

type Contexto = {
  unidad: string;
  base: Date;
  limite?: Date; // caducidad antes de las 24 h (p. ej. el inicio del evento)
  referencias: string[];
  referencia_inicio: string | null;
  alumnos: string[]; // nombres de pila relevantes
  sesion?: SesionHechos;
  pago?: PagoHechos;
  pedido?: PedidoHechos;
  saldo?: number;
  vence?: string;
};

const horaMs = 60 * 60 * 1000;

export function deudaNeta(f: FamiliaHechos): number {
  return Math.max(f.cargos.reduce((t, c) => t + c.saldo, 0) - f.a_favor, 0);
}

export function moraDias(f: FamiliaHechos, hoy: string): number {
  const vencidos = f.cargos.filter((c) => c.vence < hoy).map((c) => c.vence).sort();
  return vencidos.length === 0 ? 0 : diasEntre(vencidos[0], hoy);
}

export function unirNombres(nombres: string[]): string {
  const unicos = [...new Set(nombres)];
  if (unicos.length <= 1) return unicos[0] ?? "";
  return `${unicos.slice(0, -1).join(", ")} y ${unicos.at(-1)}`;
}

function cumpleCondicion(c: Condicion, f: FamiliaHechos, ctx: Contexto, hoy: string): boolean {
  switch (c.campo) {
    case "familia":
      return c.op === "en" ? c.valor.includes(f.id) : !c.valor.includes(f.id);
    case "grupo": {
      const tiene = f.alumnos.some((a) => a.grupos.some((g) => c.valor.includes(g)));
      return c.op === "en" ? tiene : !tiene;
    }
    case "categoria": {
      const tiene = f.alumnos.some((a) => a.categoria !== null && c.valor.includes(a.categoria));
      return c.op === "en" ? tiene : !tiene;
    }
    case "deuda":
      return c.op === "mayor_o_igual" ? deudaNeta(f) >= c.valor : deudaNeta(f) < c.valor;
    case "mora_dias":
      return moraDias(f, hoy) >= c.valor && deudaNeta(f) > 0;
    case "tipo_evento":
      return ctx.sesion?.tipo === c.valor;
  }
}

export function cumpleGrupo(g: Grupo, f: FamiliaHechos, ctx: Contexto, hoy: string): boolean {
  if (g.elementos.length === 0) return true;
  const resultados = g.elementos.map((e) => (e.tipo === "grupo" ? cumpleGrupo(e, f, ctx, hoy) : cumpleCondicion(e, f, ctx, hoy)));
  return g.union === "y" ? resultados.every(Boolean) : resultados.some(Boolean);
}

function contextosDe(regla: ReglaPlan, f: FamiliaHechos, hechos: Hechos, desde: Date, hasta: Date): Contexto[] {
  const d = regla.definicion.disparador;
  const hora = regla.definicion.calendario.hora_desde;
  const todos = f.alumnos.map((a) => a.nombre);
  switch (d.tipo) {
    case "fecha":
      return [{ unidad: `fecha:${d.fecha}`, base: desdeMexico(d.fecha, d.hora), referencias: [], referencia_inicio: null, alumnos: todos }];
    case "recurrencia": {
      const fechas: Contexto[] = [];
      let fecha = d.desde;
      for (let k = 0; k < 400; k++) {
        const base = desdeMexico(fecha, d.hora);
        if (base > hasta) break;
        if (base.getTime() >= desde.getTime() - 2 * 24 * horaMs) {
          fechas.push({ unidad: `rec:${fecha}`, base, referencias: [], referencia_inicio: null, alumnos: todos });
        }
        fecha = d.unidad === "meses" ? sumarMeses(d.desde, (k + 1) * d.cada) : sumarDias(fecha, d.unidad === "semanas" ? 7 * d.cada : d.cada);
      }
      return fechas;
    }
    case "vencimiento": {
      // Hermanos agrupados: un mensaje por familia y fecha de vencimiento.
      const porFecha = new Map<string, CargoHechos[]>();
      for (const c of f.cargos) porFecha.set(c.vence, [...(porFecha.get(c.vence) ?? []), c]);
      return [...porFecha.entries()].map(([vence, cargos]) => {
        const dia = sumarDias(vence, d.momento === "antes" ? -d.dias : d.dias);
        const nombres = cargos.map((c) => f.alumnos.find((a) => a.id === c.alumno)?.nombre).filter((n): n is string => !!n);
        return {
          unidad: `vence:${vence}`,
          base: desdeMexico(dia, hora),
          referencias: cargos.map((c) => c.id).sort(),
          referencia_inicio: null,
          alumnos: nombres.length > 0 ? nombres : todos,
          saldo: cargos.reduce((t, c) => t + c.saldo, 0),
          vence,
        };
      });
    }
    case "antes_evento":
    case "despues_evento":
    case "evento_cambiado":
    case "evento_cancelado": {
      const resultado: Contexto[] = [];
      for (const s of hechos.sesiones) {
        const alumnos = f.alumnos.filter((a) => a.grupos.includes(s.grupo)).map((a) => a.nombre);
        if (alumnos.length === 0) continue;
        const inicio = new Date(s.inicio);
        const base = { referencias: [s.id], alumnos, sesion: s };
        if (d.tipo === "antes_evento" || d.tipo === "despues_evento") {
          if (s.estado !== "programada") continue;
          const desfase = d.cantidad * (d.unidad === "horas" ? horaMs : 24 * horaMs);
          resultado.push({
            ...base,
            unidad: `sesion:${s.id}:${d.tipo === "antes_evento" ? "antes" : "despues"}`,
            base: new Date(inicio.getTime() + (d.tipo === "antes_evento" ? -desfase : desfase)),
            limite: d.tipo === "antes_evento" ? inicio : undefined,
            referencia_inicio: s.inicio,
          });
        } else if (d.tipo === "evento_cambiado") {
          const cambio = s.cambios.filter((c) => c.accion === "modificar").at(-1);
          if (!cambio || s.estado !== "programada") continue;
          resultado.push({ ...base, unidad: `sesion:${s.id}:v${s.version}`, base: new Date(cambio.en), limite: inicio, referencia_inicio: s.inicio });
        } else {
          const cancelacion = s.cambios.filter((c) => c.accion === "cancelar").at(-1);
          if (!cancelacion || s.estado !== "cancelada" || inicio <= new Date(cancelacion.en)) continue;
          resultado.push({ ...base, unidad: `sesion:${s.id}:cancelada`, base: new Date(cancelacion.en), limite: inicio, referencia_inicio: null });
        }
      }
      return resultado;
    }
    case "pago_validado":
    case "pago_rechazado": {
      const estado = d.tipo === "pago_validado" ? "validado" : "observado";
      return f.pagos
        .filter((p) => p.estado === estado)
        .map((p) => ({ unidad: `pago:${p.id}:${estado}`, base: new Date(p.revisado_en), referencias: [p.id], referencia_inicio: null, alumnos: todos, pago: p }));
    }
    case "pedido_listo":
      return f.pedidos.map((p) => ({ unidad: `pedido:${p.id}`, base: new Date(p.confirmado_en), referencias: [p.id], referencia_inicio: null, alumnos: todos, pedido: p }));
  }
}

function variables(regla: ReglaPlan, f: FamiliaHechos, ctx: Contexto, portal: string | null): Record<string, string> {
  const s = ctx.sesion;
  const todos: Record<string, () => string> = {
    familia: () => f.nombre,
    alumnos: () => unirNombres(ctx.alumnos),
    saldo: () => formatMxn(ctx.saldo ?? deudaNeta(f)),
    vence: () => textoDia(ctx.vence ?? f.cargos.map((c) => c.vence).sort()[0] ?? enMexico(ctx.base).fecha),
    portal: () => portal ?? "el portal de familias",
    importe: () => formatMxn(ctx.pago?.importe ?? 0),
    fecha_pago: () => (ctx.pago ? textoDia(ctx.pago.fecha) : ""),
    recibo: () => (ctx.pago?.recibo ? String(ctx.pago.recibo) : "en trámite"),
    evento: () => (s ? (s.titulo ?? (s.tipo === "partido" ? "partido" : "entrenamiento")) : "actividad"),
    fecha: () => (s ? textoDia(new Date(s.inicio)) : textoDia(ctx.base)),
    hora: () => (s ? textoHora(new Date(s.inicio)) : textoHora(ctx.base)),
    lugar: () => s?.lugar ?? "la cancha del club",
    pedido: () => (ctx.pedido ? `n.º ${ctx.pedido.numero}` : ""),
    total: () => formatMxn(ctx.pedido?.total ?? 0),
  };
  return Object.fromEntries(regla.variables.map((v) => [v, (todos[v] ?? (() => ""))()]));
}

export type OpcionesPlan = { desde: Date; hasta: Date; ahora: Date; portal?: string | null };

export function planificar(regla: ReglaPlan, hechos: Hechos, opciones: OpcionesPlan): Plan {
  const { definicion } = regla;
  const { calendario, frecuencia } = definicion;
  const ventana = { dias: calendario.dias, hora_desde: calendario.hora_desde, hora_hasta: calendario.hora_hasta, silencios: calendario.silencios };
  const finVigencia = calendario.hasta ? desdeMexico(sumarDias(calendario.hasta, 1)) : null;
  const inicioVigencia = calendario.desde ? desdeMexico(calendario.desde) : null;
  const hoy = enMexico(opciones.ahora).fecha;
  const finalidad = finalidadDe[regla.proposito];
  const candidatos: Candidato[] = [];
  const omisiones: Omision[] = [];
  const claves = new Set<string>();

  for (const f of hechos.familias) {
    for (const ctx of contextosDe(regla, f, hechos, opciones.desde, opciones.hasta)) {
      const repeticiones = definicion.disparador.tipo === "vencimiento" || definicion.disparador.tipo === "fecha" ? frecuencia.maximo : 1;
      for (let k = 0; k < repeticiones; k++) {
        const ocurrencia = new Date(ctx.base.getTime() + k * frecuencia.intervalo_dias * 24 * horaMs);
        // Fuera del intervalo pedido o de la vigencia de la regla: no toca.
        if (ocurrencia < new Date(opciones.desde.getTime() - 2 * 24 * horaMs) || ocurrencia > opciones.hasta) continue;
        if ((inicioVigencia && ocurrencia < inicioVigencia) || (finVigencia && ocurrencia >= finVigencia)) continue;

        // Audiencia. Los cobros solo alcanzan a familias con deuda.
        if (!cumpleGrupo(definicion.audiencia, f, ctx, hoy)) continue;
        const pendiente = f.cargos.reduce((t, c) => t + c.saldo, 0);
        if (regla.proposito === "cobros" && pendiente === 0) continue;

        const caducaNatural = new Date(ocurrencia.getTime() + 24 * horaMs);
        let caduca = ctx.limite && ctx.limite < caducaNatural ? ctx.limite : caducaNatural;
        if (finVigencia && finVigencia < caduca) caduca = finVigencia;
        if (caduca <= opciones.ahora) continue; // ya pasó: no se recupera

        const base = { regla: regla.id, version: regla.version, familia: f.id, familiaNombre: f.nombre, unidad: ctx.unidad, ocurrencia: ocurrencia.toISOString() };
        const omitir = (motivo: string, contacto: string | null = null) => omisiones.push({ ...base, contacto, motivo });

        if (definicion.exclusiones && cumpleGrupo(definicion.exclusiones, f, ctx, hoy)) {
          omitir("exclusion");
          continue;
        }
        if (regla.proposito === "cobros" && deudaNeta(f) === 0) {
          omitir("deuda_compensada");
          continue;
        }
        // D037: no se reclama lo que está en revisión. Si todo lo reclamado
        // está en pausa se omite; si es una parte, el mensaje nombra solo el
        // resto. El despacho vuelve a comprobarlo antes de enviar.
        let reclamo = ctx;
        if (regla.proposito === "cobros") {
          const relevantes = ctx.referencias.length > 0 ? f.cargos.filter((c) => ctx.referencias.includes(c.id)) : f.cargos;
          const activos = relevantes.filter((c) => !c.en_pausa);
          if (activos.length === 0) {
            omitir("reclamo_en_pausa");
            continue;
          }
          if (activos.length < relevantes.length) {
            const suma = activos.reduce((t, c) => t + c.saldo, 0);
            reclamo = {
              ...ctx,
              referencias: ctx.referencias.length > 0 ? activos.map((c) => c.id).sort() : ctx.referencias,
              saldo: ctx.saldo !== undefined ? suma : Math.max(suma - f.a_favor, 0),
              vence: ctx.vence ?? activos.map((c) => c.vence).sort()[0],
            };
            if (reclamo.saldo === 0) {
              omitir("reclamo_en_pausa");
              continue;
            }
          }
        }
        if (f.contactos.length === 0) {
          omitir("sin_contacto");
          continue;
        }
        const autorizados = f.contactos.filter((c) => finalidad !== null && c.finalidades.includes(finalidad));
        if (autorizados.length === 0) {
          omitir("sin_consentimiento");
          continue;
        }
        const desdeEnvio = ocurrencia > opciones.ahora ? ocurrencia : opciones.ahora;
        const programado = siguienteHueco(ventana, desdeEnvio, caduca);
        if (!programado) {
          omitir("fuera_de_horario");
          continue;
        }
        const vars = variables(regla, f, reclamo, opciones.portal ?? null);
        for (const c of autorizados) {
          const clave = `whatsapp:${regla.proposito}:${ctx.unidad}:${c.id}:${ocurrencia.toISOString()}`;
          if (claves.has(clave)) continue;
          claves.add(clave);
          candidatos.push({
            ...base,
            clave,
            contacto: c.id,
            telefono: c.telefono,
            programado_para: programado.toISOString(),
            caduca_en: caduca.toISOString(),
            referencias: reclamo.referencias,
            referencia_inicio: reclamo.referencia_inicio,
            ventana,
            variables: vars,
          });
        }
      }
    }
  }
  candidatos.sort((a, b) => a.programado_para.localeCompare(b.programado_para) || a.clave.localeCompare(b.clave));
  return { candidatos, omisiones };
}

// Texto de una plantilla con sus variables, para vistas previas.
export function renderizar(cuerpo: string, orden: string[], valores: Record<string, string>): string {
  return cuerpo.replace(/\{\{(\d+)\}\}/g, (_, n: string) => {
    const nombre = orden[Number(n) - 1];
    return nombre ? (valores[nombre] ?? `[${nombre}]`) : `{{${n}}}`;
  });
}
