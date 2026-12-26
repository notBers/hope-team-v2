import { describe, expect, it } from "vitest";
import { describirCambio } from "./registro";

const nombres = {
  familias: new Map([["f1", "Familia Carrera"]]),
  grupos: new Map([
    ["g1", "Sub 12 A"],
    ["g2", "Sub 12 B"],
  ]),
  categorias: new Map([
    ["c1", "Sub 12 masculino"],
    ["c2", "Sub 14 masculino"],
  ]),
};

describe("registro de cambios", () => {
  it("describe la carga, la sustitución y el retiro de la foto con su motivo", () => {
    expect(describirCambio("subir_foto", {}, nombres)).toBe("Foto de perfil cargada por la familia");
    expect(describirCambio("sustituir_foto", {}, nombres)).toBe("Foto de perfil sustituida por la familia");
    expect(describirCambio("retirar_foto", { por: "familia", motivo: null }, nombres)).toBe("Foto de perfil retirada por la familia");
    expect(describirCambio("retirar_foto", { por: "administración", motivo: "Pedido de la familia" }, nombres)).toBe(
      "Foto de perfil retirada por la administración. Motivo: Pedido de la familia",
    );
  });

  it("describe el cambio de grupo con origen y destino", () => {
    expect(describirCambio("asignar_grupo", { desde: "g1", hasta: "g2" }, nombres)).toBe("Cambio de grupo: Sub 12 A → Sub 12 B");
    expect(describirCambio("asignar_grupo", { desde: null, hasta: "g1" }, nombres)).toBe("Asignación al grupo Sub 12 A");
  });

  it("describe correcciones de nombre y categoría", () => {
    expect(
      describirCambio(
        "corregir",
        {
          antes: { nombres: "Emilia", apellidos: "Carrera", categoria_id: "c1" },
          despues: { nombres: "Emilia Sofía", apellidos: "Carrera", categoria_id: "c2" },
        },
        nombres,
      ),
    ).toBe("Corrección de nombre: Emilia Carrera → Emilia Sofía Carrera; categoría: Sub 12 masculino → Sub 14 masculino");
  });

  it("nombra la familia del vínculo", () => {
    expect(describirCambio("vincular_familia", { familia_id: "f1" }, nombres)).toBe("Vínculo con Familia Carrera");
    expect(describirCambio("desvincular_familia", { familia_id: "otra" }, nombres)).toBe("Fin del vínculo con una familia");
  });
});

describe("registro de documentos", () => {
  const conTipos = { ...nombres, tipos: new Map([["t1", "Certificado médico"]]) };

  it("describe subida, sustitución, observación y aprobación con su tipo y versión", () => {
    expect(describirCambio("subir_documento", { tipo_id: "t1", version: 1 }, conTipos)).toBe("Documento recibido: Certificado médico (versión 1)");
    expect(describirCambio("sustituir_documento", { tipo_id: "t1", version: 2 }, conTipos)).toBe("Documento sustituido: Certificado médico (versión 2)");
    expect(describirCambio("observar_documento", { tipo_id: "t1", version: 1, observacion: "No se lee." }, conTipos)).toBe(
      "Corrección pedida: Certificado médico (versión 1): No se lee.",
    );
    expect(describirCambio("aprobar_documento", { tipo_id: "x", version: 2 }, nombres)).toBe("Documento aprobado: documento (versión 2)");
  });
});

describe("registro de planes y beneficios", () => {
  const conPlanes = { ...nombres, planes: new Map([["p1", "Mensualidad Sub 10 a Sub 12"]]) };

  it("describe planes con sus fechas", () => {
    expect(describirCambio("asignar_plan", { plan_id: "p1", vigente_desde: "2027-01-01", vigente_hasta: null }, conPlanes)).toMatch(
      /^Plan asignado: Mensualidad Sub 10 a Sub 12, desde 1 ene 2027$/,
    );
    expect(describirCambio("anular_plan", { plan_id: "p1", motivo: "Error" }, conPlanes)).toBe("Plan anulado: Mensualidad Sub 10 a Sub 12. Motivo: Error");
  });

  it("describe beneficios con valor, plan, fechas y motivo", () => {
    expect(
      describirCambio(
        "registrar_beneficio",
        { plan_id: "p1", tipo: "beca", modalidad: "porcentaje", porcentaje: 50, importe_centavos: null, motivo: "Deportiva", vigente_desde: "2027-01-01", vigente_hasta: "2027-06-30" },
        conPlanes,
      ),
    ).toMatch(/^Beneficio registrado: Beca, 50 % de descuento en Mensualidad Sub 10 a Sub 12, del 1 ene 2027 al 30 jun 2027\. Motivo: Deportiva$/);
    expect(describirCambio("anular_beneficio", { tipo: "hermanos", motivo: "Duplicado" }, conPlanes)).toBe(
      "Beneficio anulado (descuento de hermanos). Motivo: Duplicado",
    );
  });

  it("describe cargos, aplicaciones y correcciones", () => {
    const mes = { plan_id: "p1", periodo_desde: "2026-12-01", periodo_hasta: "2026-12-31" };
    expect(describirCambio("emitir_cargo", { ...mes, importe_centavos: 6000, modo: "calculado" }, conPlanes)).toBe(
      "Cargo emitido: Mensualidad Sub 10 a Sub 12 · diciembre de 2026, $60.00",
    );
    expect(describirCambio("emitir_cargo", { ...mes, importe_centavos: 4500, modo: "manual", motivo: "Mes parcial" }, conPlanes)).toBe(
      "Cargo emitido: Mensualidad Sub 10 a Sub 12 · diciembre de 2026, $45.00. Motivo: Mes parcial",
    );
    expect(describirCambio("aplicar_pago", { ...mes, importe_centavos: 6000, recibo: 3 }, conPlanes)).toBe(
      "Pago aplicado del recibo R-000003: $60.00 a Mensualidad Sub 10 a Sub 12 · diciembre de 2026",
    );
    expect(describirCambio("corregir_aplicacion", { ...mes, importe_centavos: 6000, motivo: "Hijo equivocado" }, conPlanes)).toBe(
      "Aplicación corregida: $60.00 retirados de Mensualidad Sub 10 a Sub 12 · diciembre de 2026. Motivo: Hijo equivocado",
    );
  });
});
