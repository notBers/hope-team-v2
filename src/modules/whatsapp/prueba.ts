// Prueba externa controlada: plantilla `hello_world` de Meta (aprobada en las
// cuentas de prueba, sin variables ni datos personales) a un destinatario de
// la lista autorizada. Sin todas las condiciones, solo se devuelve el plan.

import { cuerpoMensaje, enviarAMeta, patronVersion, type EntornoMeta, type ResultadoEnvio } from "./meta";
import { enmascarar, listaAutorizada, normalizarTelefono } from "./telefono";
import { bloqueoDePrueba } from "./transporte";

export type PlanPrueba = {
  condiciones: { nombre: string; cumple: boolean }[];
  comando: string;
  cuerpo: Record<string, unknown> | null;
  ejecutado: boolean;
  resultado: ResultadoEnvio | null;
  nota: string;
};

export async function planDePrueba(entorno: EntornoMeta, destinatario: string | null, enviar: boolean, f: typeof fetch): Promise<PlanPrueba> {
  const autorizados = listaAutorizada(entorno.testRecipients ?? undefined);
  const para = destinatario ? normalizarTelefono(destinatario) : (autorizados[0] ?? null);
  const condiciones = [
    { nombre: "WA_TEST_TOKEN presente", cumple: Boolean(entorno.token) },
    { nombre: "WA_TEST_PHONE_NUMBER_ID presente (remitente de prueba)", cumple: Boolean(entorno.phoneNumberId) },
    { nombre: "WA_GRAPH_VERSION con forma vNN.N", cumple: Boolean(entorno.graphVersion && patronVersion.test(entorno.graphVersion)) },
    { nombre: "WA_TEST_RECIPIENT con al menos un número E.164", cumple: autorizados.length > 0 },
    { nombre: "Destinatario dentro de la lista autorizada", cumple: para !== null && autorizados.includes(para) },
    { nombre: "WA_ALLOW_TEST_SEND=true", cumple: entorno.allowTestSend },
    { nombre: "Orden explícita de envío (enviar: true)", cumple: enviar },
  ];
  const mensaje = { tipo: "plantilla" as const, clave: "hello_world", idioma: "en_US", parametros: [] };
  const referencia = "prueba:manual";
  const cuerpo = para ? cuerpoMensaje(para, mensaje, referencia) : null;
  const visible = cuerpo ? { ...cuerpo, to: para ? enmascarar(para) : null } : null;
  const comando = [
    `curl -sS -X POST "https://graph.facebook.com/${entorno.graphVersion ?? "<WA_GRAPH_VERSION>"}/<WA_TEST_PHONE_NUMBER_ID>/messages" \\`,
    `  -H "Authorization: Bearer $WA_TEST_TOKEN" -H "Content-Type: application/json" \\`,
    `  -d '{"messaging_product":"whatsapp","to":"<WA_TEST_RECIPIENT sin +>","type":"template","template":{"name":"hello_world","language":{"code":"en_US"}}}'`,
  ].join("\n");
  const listo = condiciones.every((c) => c.cumple);
  if (!listo || !para || bloqueoDePrueba(entorno, para) !== null) {
    return { condiciones, comando, cuerpo: visible, ejecutado: false, resultado: null, nota: "No se envió nada: faltan condiciones. El comando queda preparado." };
  }
  const resultado = await enviarAMeta(entorno, para, mensaje, referencia, f);
  return { condiciones, comando, cuerpo: visible, ejecutado: true, resultado, nota: "Se intentó un único envío de prueba." };
}
