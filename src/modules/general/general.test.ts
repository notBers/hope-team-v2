import { describe, expect, it } from "vitest";
import { accionClara, resumenDetalle } from "./textos";
import { leerFiltrosAuditoria, leerInvitacion, leerPermisos } from "./validacion";

const area = "0a000000-0000-4000-8000-000000000001";

function formulario(campos: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.append(k, v);
  return form;
}

describe("administración general", () => {
  it("lee permisos por área y rechaza niveles inventados", () => {
    expect(leerPermisos(formulario({ [`nivel-${area}`]: "consulta" }))).toEqual({ datos: [{ area_id: area, nivel: "consulta" }] });
    expect(leerPermisos(formulario({ [`nivel-${area}`]: "" }))).toEqual({ datos: [] });
    expect(leerPermisos(formulario({ [`nivel-${area}`]: "dueño" }))).toHaveProperty("error");
  });

  it("arma la invitación según el rol", () => {
    const base = { email: " Persona@Ejemplo.TEST ", nombre: "Ana" };
    expect(leerInvitacion(formulario({ ...base, rol: "mecanico", "ficha-mecanico": area, [`nivel-${area}`]: "gestion" }))).toEqual({
      datos: { email: "persona@ejemplo.test", personal: { rol: "mecanico", nombre: "Ana", ficha_id: area } },
    });
    expect(leerInvitacion(formulario({ ...base, rol: "administrador" }))).toHaveProperty("error");
    expect(leerInvitacion(formulario({ ...base, rol: "administrador", general: "si" }))).toMatchObject({ datos: { personal: { general: true, areas: [] } } });
    expect(leerInvitacion(formulario({ ...base, rol: "rider" }))).toHaveProperty("error");
  });

  it("filtros de auditoría y lenguaje claro", () => {
    expect(leerFiltrosAuditoria({ entidad: "toString", area: "x", desde: "2027-02-01", hasta: "2027-01-01", pagina: "2" })).toEqual({
      entidad: null,
      area: null,
      desde: "2027-01-01",
      hasta: "2027-02-01",
      pagina: 2,
    });
    expect(leerFiltrosAuditoria({ entidad: "pago", area: "general" })).toMatchObject({ entidad: "pago", area: "general" });
    expect(accionClara("cambiar_permisos")).toBe("Cambió permisos");
    expect(accionClara("algo_nuevo")).toBe("Algo nuevo");
    expect(resumenDetalle({ nombre: "Ana", familia_id: area })).toBe("Nombre: Ana");
  });
});
