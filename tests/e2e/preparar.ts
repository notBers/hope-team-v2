import { expect, request } from "@playwright/test";

// Sube las imágenes de muestra que la base recién poblada ya referencia.
export default async function preparar() {
  const api = await request.newContext({ baseURL: "http://127.0.0.1:3200" });
  await expect(async () => {
    const r = await api.post("/api/demo/archivos", { headers: { authorization: `Bearer ${process.env.PROGRAMADOR_EMISION_SECRETO}` }, timeout: 90_000 });
    expect(r.status(), await r.text()).toBe(200);
  }).toPass({ timeout: 120_000 });
  await api.dispose();
}
