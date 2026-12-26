"use server";

import { revalidatePath } from "next/cache";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import { mensajeDeError, type Resultado } from "../../academia/admin/validacion";
import { createSupabaseServerClient } from "../../../shared/supabase/server";
import {
  leerAsignacion,
  leerBeneficio,
  leerFinal,
  leerMotivo,
  leerPlan,
  leerRegla,
  leerTarifa,
  reglasCobro,
  type ReglaCobro,
} from "./validacion";
import { hoyEnMexicoIso } from "./vigencia";

// Cada acción valida el formulario y llama a una función `admin_*` con la
// sesión de quien la usa. La base comprueba el rol, bloquea filas y registra el
// cambio. Ninguna acción emite cargos.

async function ejecutar<T>(
  leido: Resultado<T>,
  nombre: string,
  argumentos: (datos: T) => Record<string, unknown>,
  ok: string,
  rutas: string[],
): Promise<EstadoFormulario> {
  if ("error" in leido) return { error: leido.error, vez: Date.now() };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc(nombre, argumentos(leido.datos));
  if (error) return { error: mensajeDeError(error), vez: Date.now() };
  for (const ruta of rutas) revalidatePath(ruta);
  return { ok, vez: Date.now() };
}

const rutaPlanes = ["/admin/planes"];
const rutasAlumno = (alumnoId: string) => [`/admin/alumnos/${alumnoId}`];

export async function guardarPlan(_previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerPlan(form),
    "admin_guardar_plan",
    (d) => ({
      p_id: d.id,
      p_nombre: d.nombre,
      p_tipo: d.tipo,
      p_periodicidad: d.periodicidad,
      p_area: d.area,
      p_descripcion: d.descripcion,
      p_solicitable: d.solicitable,
      p_modo: d.modo,
    }),
    "Plan guardado.",
    rutaPlanes,
  );
}

export async function archivarPlan(planId: string, archivar: boolean, _previo: EstadoFormulario, _form: FormData) {
  void _form;
  return ejecutar(
    { datos: archivar },
    "admin_archivar_plan",
    (valor) => ({ p_id: planId, p_archivar: valor }),
    archivar ? "Plan archivado." : "Plan restaurado.",
    rutaPlanes,
  );
}

export async function crearTarifa(planId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerTarifa(form, hoyEnMexicoIso()),
    "admin_crear_tarifa",
    (d) => ({ p_plan: planId, p_importe_centavos: d.centavos, p_desde: d.desde }),
    "Tarifa programada.",
    rutaPlanes,
  );
}

export async function anularTarifa(tarifaId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(leerMotivo(form), "admin_anular_tarifa", (motivo) => ({ p_tarifa: tarifaId, p_motivo: motivo }), "Tarifa anulada.", rutaPlanes);
}

export async function guardarRegla(clave: ReglaCobro, _previo: EstadoFormulario, form: FormData) {
  if (!reglasCobro.includes(clave)) return { error: "La regla no es válida.", vez: Date.now() };
  return ejecutar(
    leerRegla(clave, form),
    "admin_guardar_regla_cobro",
    (d) => ({ p_clave: clave, p_porcentaje: d.porcentaje, p_opcion: d.opcion }),
    "Valor anotado. No se aplica automáticamente.",
    rutaPlanes,
  );
}

export async function asignarPlan(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerAsignacion(form),
    "admin_asignar_plan",
    (d) => ({ p_alumno: alumnoId, p_plan: d.planId, p_desde: d.desde, p_hasta: d.hasta }),
    "Plan asignado.",
    rutasAlumno(alumnoId),
  );
}

export async function finalizarPlan(alumnoId: string, asignacionId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerFinal(form),
    "admin_finalizar_plan",
    (hasta) => ({ p_asignacion: asignacionId, p_hasta: hasta }),
    "Fecha de fin guardada.",
    rutasAlumno(alumnoId),
  );
}

export async function anularPlan(alumnoId: string, asignacionId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerMotivo(form),
    "admin_anular_plan",
    (motivo) => ({ p_asignacion: asignacionId, p_motivo: motivo }),
    "Plan anulado.",
    rutasAlumno(alumnoId),
  );
}

export async function registrarBeneficio(alumnoId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerBeneficio(form),
    "admin_registrar_beneficio",
    (d) => ({
      p_alumno: alumnoId,
      p_plan: d.planId,
      p_tipo: d.tipo,
      p_modalidad: d.modalidad,
      p_porcentaje: d.porcentaje,
      p_importe_centavos: d.centavos,
      p_motivo: d.motivo,
      p_desde: d.desde,
      p_hasta: d.hasta,
    }),
    "Beneficio registrado.",
    rutasAlumno(alumnoId),
  );
}

export async function finalizarBeneficio(alumnoId: string, beneficioId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerFinal(form),
    "admin_finalizar_beneficio",
    (hasta) => ({ p_beneficio: beneficioId, p_hasta: hasta }),
    "Fecha de fin guardada.",
    rutasAlumno(alumnoId),
  );
}

export async function anularBeneficio(alumnoId: string, beneficioId: string, _previo: EstadoFormulario, form: FormData) {
  return ejecutar(
    leerMotivo(form),
    "admin_anular_beneficio",
    (motivo) => ({ p_beneficio: beneficioId, p_motivo: motivo }),
    "Beneficio anulado.",
    rutasAlumno(alumnoId),
  );
}
