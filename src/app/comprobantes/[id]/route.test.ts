import { expect, test, vi } from "vitest";
import { GET } from "./route";

vi.mock("../../../shared/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "familia" } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              ruta: "familia/archivo.pdf",
              tipo_mime: "application/pdf",
              nombre_original: ("x".repeat(119) + "📄.pdf").slice(0, 120),
            },
          }),
        }),
      }),
    }),
  }),
}));

vi.mock("../../../shared/supabase/privileged", () => ({
  createPrivilegedSupabaseClient: () => ({
    storage: { from: () => ({ download: async () => ({ data: new Blob(["%PDF-"]) }) }) },
  }),
}));

test.each([["?ver=1", "inline"], ["", "attachment"]])(
  "sirve un comprobante con un nombre antiguo truncado en modo %s",
  async (consulta, disposicion) => {
    const id = "81000000-0000-4000-8000-000000000001";
    const respuesta = await GET(new Request(`https://ejemplo.test/comprobantes/${id}${consulta}`), {
      params: Promise.resolve({ id }),
    });
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get("Content-Disposition")).toBe(
      `${disposicion}; filename*=UTF-8''${"x".repeat(119)}%EF%BF%BD`,
    );
  },
);
