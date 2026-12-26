import { formatUsd } from "../../../shared/format-usd";
import { describirPeriodo, numeroRecibo } from "../../finanzas/cobros/saldos";
import { describirValor, formatearDia, textoTipoBeneficio, type BeneficioValor } from "../../finanzas/planes/vigencia";

// Texto legible para cada entrada del registro de cambios de un alumno.
type Nombres = {
  familias: Map<string, string>;
  grupos: Map<string, string>;
  categorias: Map<string, string>;
  tipos?: Map<string, string>;
  planes?: Map<string, string>;
};

function dia(valor: unknown): string | null {
  return typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? formatearDia(valor) : null;
}

function periodo(detalle: Record<string, unknown>): string {
  const desde = dia(detalle.vigente_desde);
  const hasta = dia(detalle.vigente_hasta);
  if (!desde) return "";
  return hasta ? `, del ${desde} al ${hasta}` : `, desde ${desde}`;
}

function tipoBeneficio(valor: unknown): string {
  return textoTipoBeneficio[valor as keyof typeof textoTipoBeneficio] ?? "Beneficio";
}

function motivo(detalle: Record<string, unknown>): string {
  return typeof detalle.motivo === "string" ? `. Motivo: ${detalle.motivo}` : "";
}

// Plan y período de un cargo: «Mensualidad · diciembre de 2026».
function cargo(detalle: Record<string, unknown>, plan: string): string {
  const desde = texto(detalle.periodo_desde);
  const hasta = texto(detalle.periodo_hasta);
  return desde && hasta ? `${plan} · ${describirPeriodo(desde, hasta)}` : plan;
}

function importe(valor: unknown): string {
  return typeof valor === "number" ? formatUsd(valor) : "importe no válido";
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" ? valor : null;
}

export function describirCambio(accion: string, detalle: Record<string, unknown>, nombres: Nombres): string {
  const familia = nombres.familias.get(texto(detalle.familia_id) ?? "") ?? "una familia";
  const plan = nombres.planes?.get(texto(detalle.plan_id) ?? "") ?? "un plan";
  switch (accion) {
    case "crear":
      return "Alta del alumno";
    case "corregir": {
      const antes = (detalle.antes ?? {}) as Record<string, unknown>;
      const despues = (detalle.despues ?? {}) as Record<string, unknown>;
      const cambios: string[] = [];
      if (antes.nombres !== despues.nombres || antes.apellidos !== despues.apellidos) {
        cambios.push(`nombre: ${antes.nombres} ${antes.apellidos} → ${despues.nombres} ${despues.apellidos}`);
      }
      if (antes.categoria_id !== despues.categoria_id) {
        const de = nombres.categorias.get(texto(antes.categoria_id) ?? "") ?? "otra";
        const a = nombres.categorias.get(texto(despues.categoria_id) ?? "") ?? "otra";
        cambios.push(`categoría: ${de} → ${a}`);
      }
      return cambios.length > 0 ? `Corrección de ${cambios.join("; ")}` : "Corrección de datos";
    }
    case "vincular_familia":
      return `Vínculo con ${familia}`;
    case "desvincular_familia":
      return `Fin del vínculo con ${familia}`;
    case "matricular":
      return "Matrícula en la sede";
    case "asignar_grupo": {
      const hasta = nombres.grupos.get(texto(detalle.hasta) ?? "") ?? "otro grupo";
      const desde = texto(detalle.desde);
      return desde ? `Cambio de grupo: ${nombres.grupos.get(desde) ?? "otro grupo"} → ${hasta}` : `Asignación al grupo ${hasta}`;
    }
    case "subir_foto":
      return "Foto de perfil cargada por la familia";
    case "sustituir_foto":
      return "Foto de perfil sustituida por la familia";
    case "retirar_foto":
      return detalle.por === "administración" ? `Foto de perfil retirada por la administración${motivo(detalle)}` : "Foto de perfil retirada por la familia";
    case "subir_documento":
    case "sustituir_documento":
    case "aprobar_documento":
    case "observar_documento": {
      const tipo = nombres.tipos?.get(texto(detalle.tipo_id) ?? "") ?? "documento";
      const version = typeof detalle.version === "number" ? ` (versión ${detalle.version})` : "";
      const verbo = {
        subir_documento: "Documento recibido",
        sustituir_documento: "Documento sustituido",
        aprobar_documento: "Documento aprobado",
        observar_documento: "Corrección pedida",
      }[accion];
      const observacion = accion === "observar_documento" && texto(detalle.observacion) ? `: ${texto(detalle.observacion)}` : "";
      return `${verbo}: ${tipo}${version}${observacion}`;
    }
    case "asignar_plan":
      return `Plan asignado: ${plan}${periodo(detalle)}`;
    case "finalizar_plan":
      return `Fin del plan ${plan}: ${dia(detalle.vigente_hasta) ?? "fecha no válida"}`;
    case "anular_plan":
      return `Plan anulado: ${plan}${motivo(detalle)}`;
    case "registrar_beneficio":
      return `Beneficio registrado: ${tipoBeneficio(detalle.tipo)}, ${describirValor(detalle as BeneficioValor).toLowerCase()} en ${plan}${periodo(detalle)}${motivo(detalle)}`;
    case "finalizar_beneficio":
      return `Fin del beneficio (${tipoBeneficio(detalle.tipo).toLowerCase()}): ${dia(detalle.vigente_hasta) ?? "fecha no válida"}`;
    case "anular_beneficio":
      return `Beneficio anulado (${tipoBeneficio(detalle.tipo).toLowerCase()})${motivo(detalle)}`;
    case "emitir_cargo":
      return `Cargo emitido: ${cargo(detalle, plan)}, ${importe(detalle.importe_centavos)}${detalle.modo === "manual" ? `${motivo(detalle)}` : ""}`;
    case "anular_cargo":
      return `Cargo anulado: ${cargo(detalle, plan)}${motivo(detalle)}`;
    case "aplicar_pago": {
      const recibo = typeof detalle.recibo === "number" ? ` del recibo ${numeroRecibo(detalle.recibo)}` : "";
      return `Pago aplicado${recibo}: ${importe(detalle.importe_centavos)} a ${cargo(detalle, plan)}`;
    }
    case "corregir_aplicacion":
      return `Aplicación corregida: ${importe(detalle.importe_centavos)} retirados de ${cargo(detalle, plan)}${motivo(detalle)}`;
    case "archivar":
      return "Alumno archivado";
    case "restaurar":
      return "Alumno restaurado";
    default:
      return accion;
  }
}
