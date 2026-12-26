import { esUuid, limpiarTexto, type Resultado } from "../academia/admin/validacion";
import { leerPagina, valor, type ParametrosUrl } from "../../shared/listados";
import { textoEntidad } from "./textos";

// Formularios y filtros de la administración general. La base repite cada regla.

export type PermisoArea = { area_id: string; nivel: "consulta" | "gestion" };

// Un campo «nivel-<área>» por área: vacío = sin acceso.
export function leerPermisos(form: FormData): Resultado<PermisoArea[]> {
  const permisos: PermisoArea[] = [];
  for (const [campo, valorCampo] of form.entries()) {
    if (!campo.startsWith("nivel-")) continue;
    const area_id = campo.slice("nivel-".length);
    const nivel = String(valorCampo);
    if (nivel === "") continue;
    if (!esUuid(area_id) || (nivel !== "consulta" && nivel !== "gestion")) return { error: "Revisa los permisos de cada área." };
    permisos.push({ area_id, nivel });
  }
  return { datos: permisos };
}

export type Invitacion = {
  email: string;
  personal: { rol: "administrador" | "entrenador" | "mecanico"; nombre: string; general?: boolean; areas?: PermisoArea[]; ficha_id?: string };
};

export function leerInvitacion(form: FormData): Resultado<Invitacion> {
  const rol = String(form.get("rol") ?? "");
  if (rol !== "administrador" && rol !== "entrenador" && rol !== "mecanico") return { error: "Elige el rol de la cuenta." };
  const email = limpiarTexto(form.get("email")).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: "Escribe un correo válido." };
  const nombre = limpiarTexto(form.get("nombre"));
  if (nombre === "" || nombre.length > 80) return { error: "Escribe el nombre (hasta 80 caracteres)." };
  if (rol !== "administrador") {
    const ficha = String(form.get(`ficha-${rol}`) ?? "");
    return { datos: { email, personal: { rol, nombre, ...(esUuid(ficha) ? { ficha_id: ficha } : {}) } } };
  }
  const areas = leerPermisos(form);
  if ("error" in areas) return areas;
  const general = form.get("general") === "si";
  if (!general && areas.datos.length === 0) return { error: "Da acceso general o permiso en al menos un área." };
  return { datos: { email, personal: { rol, nombre, general, areas: areas.datos } } };
}

export type FiltrosAuditoria = { entidad: string | null; area: string | null; desde: string | null; hasta: string | null; pagina: number };

const fecha = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);

export function leerFiltrosAuditoria(p: ParametrosUrl): FiltrosAuditoria {
  const entidad = valor(p, "entidad");
  const area = valor(p, "area");
  let desde = fecha(valor(p, "desde"));
  let hasta = fecha(valor(p, "hasta"));
  if (desde && hasta && hasta < desde) [desde, hasta] = [hasta, desde];
  return {
    entidad: entidad && Object.hasOwn(textoEntidad, entidad) ? entidad : null,
    area: area === "general" || esUuid(area) ? area! : null,
    desde,
    hasta,
    pagina: leerPagina(valor(p, "pagina")),
  };
}
