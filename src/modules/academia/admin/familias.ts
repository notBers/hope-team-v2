import type { SupabaseClient } from "@supabase/supabase-js";
import { estadoInvitacion, type EstadoInvitacion } from "../../cuenta/invitacion/validacion";
import { paginar, patronesBusqueda, type Pagina } from "../../../shared/listados";
import type { FiltrosFamilias } from "./listados";
import { esUuid } from "./validacion";
import { estaVigente } from "./vigencia";

// Lecturas administrativas de cuentas, representantes e invitaciones con la
// sesión de la persona: RLS solo responde a la administración vigente.

type Vigencia = { vigente_desde: string; revocado_en: string | null };
type InvitacionFila = { id: string; email: string; creado_en: string; caduca_en: string; usada_en: string | null; cancelada_en: string | null };

export type Invitacion = InvitacionFila & { estado: EstadoInvitacion };

const columnasInvitacion = "id, email, creado_en, caduca_en, usada_en, cancelada_en";

function fallo(que: string, error: { message: string }): never {
  throw new Error(`No se pudo cargar ${que}: ${error.message}`);
}

export type ResumenFamilia = { id: string; nombre: string; externa: boolean; archivada: boolean; representantes: number; alumnos: number; invitacionesPendientes: number };

type FamiliaFila = { id: string; nombre: string; externa: boolean; archivado_en: string | null; familia_miembros: Vigencia[]; familia_alumnos: Vigencia[]; invitaciones: InvitacionFila[] };

// Una página de cuentas filtrada en la base por su nombre visible, sin tildes ni
// mayúsculas. Orden por nombre con desempate por id.
export async function buscarFamilias(supabase: SupabaseClient, filtros: FiltrosFamilias): Promise<Pagina<ResumenFamilia>> {
  const consulta = () => {
    let c = supabase
      .from("familias")
      .select(`id, nombre, externa, archivado_en, familia_miembros(vigente_desde, revocado_en), familia_alumnos(vigente_desde, revocado_en), invitaciones(${columnasInvitacion})`, {
        count: "exact",
      });
    for (const patron of patronesBusqueda(filtros.q)) c = c.ilike("busqueda", patron);
    return c.order("nombre").order("id");
  };
  const pagina = await paginar<FamiliaFila>(consulta, filtros.pagina, "las cuentas");
  return {
    total: pagina.total,
    filas: pagina.filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      externa: f.externa,
      archivada: f.archivado_en !== null,
      representantes: f.familia_miembros.filter((m) => estaVigente(m.vigente_desde, m.revocado_en)).length,
      alumnos: f.familia_alumnos.filter((v) => estaVigente(v.vigente_desde, v.revocado_en)).length,
      invitacionesPendientes: f.invitaciones.filter((i) => estadoInvitacion(i) === "vigente").length,
    })),
  };
}

export type DetalleFamilia = {
  id: string;
  nombre: string;
  externa: boolean;
  correo: string | null;
  telefono: string | null;
  archivada: boolean;
  representantes: { userId: string; email: string; desde: string; vigente: boolean }[];
  alumnos: { id: string; nombre: string }[];
  invitaciones: Invitacion[];
};

export async function obtenerFamilia(supabase: SupabaseClient, id: string): Promise<DetalleFamilia | null> {
  if (!esUuid(id)) return null;
  const { data, error } = await supabase
    .from("familias")
    .select(`id, nombre, externa, correo, telefono, archivado_en, familia_alumnos(vigente_desde, revocado_en, alumno:alumnos(id, nombres, apellidos)), invitaciones(${columnasInvitacion})`)
    .eq("id", id)
    .order("creado_en", { referencedTable: "invitaciones", ascending: false })
    .maybeSingle()
    .overrideTypes<
      {
        id: string;
        nombre: string;
        externa: boolean;
        correo: string | null;
        telefono: string | null;
        archivado_en: string | null;
        familia_alumnos: (Vigencia & { alumno: { id: string; nombres: string; apellidos: string } | null })[];
        invitaciones: InvitacionFila[];
      },
      { merge: false }
    >();
  if (error) fallo("la cuenta", error);
  if (!data) return null;

  const representantes = await supabase.rpc("admin_representantes_familia", { p_familia: id });
  if (representantes.error) fallo("los representantes", representantes.error);

  return {
    id: data.id,
    nombre: data.nombre,
    externa: data.externa,
    correo: data.correo,
    telefono: data.telefono,
    archivada: data.archivado_en !== null,
    representantes: (representantes.data as ({ user_id: string; email: string } & Vigencia)[]).map((r) => ({
      userId: r.user_id,
      email: r.email,
      desde: r.vigente_desde,
      vigente: estaVigente(r.vigente_desde, r.revocado_en),
    })),
    alumnos: data.familia_alumnos
      .filter((v) => v.alumno && estaVigente(v.vigente_desde, v.revocado_en))
      .map((v) => ({ id: v.alumno!.id, nombre: `${v.alumno!.nombres} ${v.alumno!.apellidos}` })),
    invitaciones: data.invitaciones.map((i) => ({ ...i, estado: estadoInvitacion(i) })),
  };
}
