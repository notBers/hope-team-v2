// Mundo ficticio para el simulador administrativo y las pruebas de volumen.
// Cuentas, números y cargos inventados, repartidos en las categorías reales
// (solo sus identificadores) para que las reglas se evalúen igual. Todo vive
// en memoria: el simulador nunca escribe en la base ni usa la red.

import type { Consulta, DatosBot, Identidad, SesionBot } from "./bot";
import type { FamiliaHechos, Hechos, SesionHechos } from "./planificador";
import { desdeMexico, enMexico, sumarDias } from "./tiempo";
import type { Finalidad, TipoEvento } from "./tipos";

export type CategoriaReal = { id: string; nombre?: string };

const apellidos = ["Mora", "Quispe", "Salazar", "Torres", "Vera", "Zambrano", "Cedeño", "Rivas", "Paredes", "León", "Ortiz", "Castro"];
const nombres = ["Ana", "Bruno", "Camila", "Diego", "Elena", "Felipe", "Gabriela", "Hugo", "Isabel", "Joaquín", "Karla", "Luis", "Martina", "Nicolás"];

// Identificador estable con forma de UUID para un índice.
export function idFicticio(prefijo: number, n: number): string {
  const hex = n.toString(16).padStart(12, "0");
  return `f${prefijo.toString(16).padStart(7, "0")}-0000-4000-8000-${hex}`;
}

export type MundoFicticio = Hechos & {
  telefonos: { telefono: string; descripcion: string }[];
  metodos: string;
};

// Familias numeradas: la 1 tiene dos hijos; la 2 comparte número con la 3
// (teléfono ambiguo); la 4 no autorizó consultas; la 5 tiene saldo a favor que
// compensa su deuda; el resto sigue un patrón regular.
export function crearMundoFicticio(ahora: Date, categorias: CategoriaReal[], cantidad = 6): MundoFicticio {
  const hoy = enMexico(ahora).fecha;
  const lista: CategoriaReal[] = categorias.length > 0 ? categorias : [{ id: idFicticio(9, 1) }];
  const familias: FamiliaHechos[] = [];
  const telefonos: MundoFicticio["telefonos"] = [];
  const venceProximo = sumarDias(hoy, 5);
  const venceVencido = sumarDias(hoy, -12);

  for (let i = 1; i <= cantidad; i++) {
    const apellido = apellidos[(i - 1) % apellidos.length] + (i > apellidos.length ? ` ${Math.ceil(i / apellidos.length)}` : "");
    const familiaId = idFicticio(1, i);
    const hijos = i === 1 ? 2 : 1 + (i % 7 === 0 ? 1 : 0);
    const alumnos = Array.from({ length: hijos }, (_, h) => {
      return { id: idFicticio(2, i * 10 + h), nombre: nombres[(i + h * 3) % nombres.length], categoria: lista[(i + h) % lista.length].id };
    });
    const telefono = i === 3 ? "+525500000002" : `+52550000${String(i).padStart(4, "0")}`;
    const finalidades: Finalidad[] = i === 4 ? ["cobros", "agenda", "tienda"] : ["cobros", "agenda", "tienda", "consultas"];
    // La familia 6 envió un comprobante que todavía está en revisión (D037):
    // con la política por defecto, su cargo no se reclama.
    const cargos = alumnos.map((a, h) => ({ id: idFicticio(3, i * 10 + h), alumno: a.id, vence: i % 3 === 0 ? venceVencido : venceProximo, saldo: i % 4 === 0 ? 0 : 6000, en_pausa: i === 6 }))
      .filter((c) => c.saldo > 0);
    familias.push({
      id: familiaId,
      nombre: `Familia ${apellido}`,
      alumnos,
      contactos: [{ id: idFicticio(4, i), telefono, finalidades }],
      cargos,
      a_favor: i === 5 ? 12000 : 0,
      pedidos: i % 5 === 1 ? [{ id: idFicticio(5, i), numero: 100 + i, total: 2500, confirmado_en: new Date(ahora.getTime() - 3600_000).toISOString() }] : [],
      pagos: i % 4 === 2 ? [{ id: idFicticio(6, i), estado: "validado", revisado_en: new Date(ahora.getTime() - 2 * 3600_000).toISOString(), importe: 6000, recibo: 500 + i, fecha: hoy }] : [],
    });
    if (i <= 6 || i % 30 === 0) {
      telefonos.push({
        telefono,
        descripcion:
          i === 1 ? "Dos hijos" : i === 2 ? "Número compartido con otra familia" : i === 3 ? "Número compartido con otra familia" : i === 4 ? "Sin autorización de consultas" : i === 5 ? "Deuda compensada con saldo a favor" : i === 6 ? "Comprobante en revisión" : "Un hijo",
      });
    }
  }
  telefonos.push({ telefono: "+525500009999", descripcion: "Número no vinculado" });

  const sesiones: SesionHechos[] = [];
  const sesion = (id: string, tipo: TipoEvento, categoriasSesion: string[], titulo: string | null, dia: string, hora: string, lugar: string) =>
    sesiones.push({ id, tipo, categorias: categoriasSesion, titulo, inicio: desdeMexico(dia, hora).toISOString(), estado: "programada", version: 1, actualizado_en: ahora.toISOString(), lugar, cambios: [] });
  for (let d = 0; d <= 30; d++) {
    const dia = sumarDias(hoy, d);
    const semana = new Date(`${dia}T12:00:00Z`).getUTCDay();
    if (semana === 2 || semana === 4) lista.forEach((c, i) => sesion(idFicticio(7, i * 100 + d), "entrenamiento", [c.id], null, dia, "17:00", "Pista de entrenamiento"));
    // Las rodadas son para todo el equipo.
    if (semana === 6) sesion(idFicticio(8, d), "rodada", [], "Rodada de equipo", dia, "08:00", "Entrada del parque");
  }

  return { familias, sesiones, telefonos, metodos: "Transferencia con comprobante en el portal. Efectivo en el taller." };
}

export type EstadoSimulador = { bajas: string[]; sesiones: Record<string, SesionBot & { expira_en: string }> };

// Datos del bot sobre el mundo ficticio. Aplica las mismas reglas de identidad
// que la base: número único, vigente y con consentimiento de consultas.
export function datosBotFicticios(mundo: MundoFicticio, estado: EstadoSimulador, ahora: Date): DatosBot {
  const contactosDe = (telefono: string) =>
    mundo.familias.flatMap((f) => f.contactos.filter((c) => c.telefono === telefono && !estado.bajas.includes(c.id)).map((c) => ({ f, c })));
  return {
    async identidad(telefono): Promise<Identidad> {
      const encontrados = contactosDe(telefono);
      if (encontrados.length === 0) {
        const dadoDeBaja = mundo.familias.some((f) => f.contactos.some((c) => c.telefono === telefono && estado.bajas.includes(c.id)));
        return { estado: dadoDeBaja ? "baja" : "desconocido" };
      }
      if (new Set(encontrados.map((e) => e.f.id)).size > 1) return { estado: "ambiguo" };
      const { f, c } = encontrados[0];
      if (!c.finalidades.includes("consultas")) return { estado: "sin_consentimiento" };
      return { estado: "ok", contacto: c.id, familia: f.id, alumnos: f.alumnos.map((a) => ({ id: a.id, nombre: a.nombre })) };
    },
    async consulta(telefono, tipo: Consulta, alumno) {
      const identidad = await this.identidad(telefono);
      if (identidad.estado !== "ok") return { estado: identidad.estado };
      const f = mundo.familias.find((x) => x.id === identidad.familia)!;
      if (alumno && !f.alumnos.some((a) => a.id === alumno)) return { estado: "alumno_ajeno" };
      const elegidos = alumno ? f.alumnos.filter((a) => a.id === alumno) : f.alumnos;
      const propias = new Set(elegidos.map((a) => a.categoria));
      const proximas = (entrenamientos: boolean) =>
        mundo.sesiones
          .filter((s) => (s.tipo === "entrenamiento") === entrenamientos && (s.categorias.length === 0 || s.categorias.some((c) => propias.has(c))) && new Date(s.inicio) > ahora)
          .slice(0, 3)
          .map((s) => ({ inicio: s.inicio, titulo: s.titulo, lugar: s.lugar, estado: s.estado }));
      const hoy = enMexico(ahora).fecha;
      const datos: Record<Consulta, unknown> = {
        saldo: [
          {
            area: "Equipo",
            pendiente: f.cargos.reduce((t, c) => t + c.saldo, 0),
            a_favor: f.a_favor,
            proximo_vencimiento: f.cargos.map((c) => c.vence).filter((v) => v >= hoy).sort()[0] ?? null,
            vencidos: f.cargos.filter((c) => c.vence < hoy).length,
          },
          { area: "Tienda y taller", pendiente: f.pedidos.reduce((t, p) => t + p.total, 0), a_favor: 0, proximo_vencimiento: null, vencidos: 0 },
        ],
        pagos: f.pagos.map((p) => ({ area: "Equipo", fecha: p.fecha, importe: p.importe, estado: p.estado, recibo: p.recibo })),
        entrenamientos: proximas(true),
        eventos: proximas(false),
        metodos: mundo.metodos,
        pedidos: f.pedidos.map((p) => ({ numero: p.numero, estado: "confirmado", total: p.total })),
        vouchers: f.pedidos.length > 0 ? [{ numero: 40, titulo: "Servicio de suspensión", estado: "en_proceso" }] : [],
      };
      return { estado: "ok", datos: datos[tipo] };
    },
    async verificarCodigo() {
      return "incorrecto";
    },
    async baja(telefono) {
      const ids = contactosDe(telefono).map((e) => e.c.id);
      estado.bajas.push(...ids);
      return ids.length;
    },
    async leerSesion(telefono) {
      return estado.sesiones[telefono] ?? null;
    },
    async guardarSesion(telefono, sesion, expira) {
      estado.sesiones[telefono] = { ...sesion, expira_en: expira.toISOString() };
    },
  };
}
