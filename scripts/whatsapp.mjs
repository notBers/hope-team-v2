// Llamadas locales al canal WhatsApp (T025) contra la app en marcha.
//   npm run whatsapp:programador            planifica, despacha y depura una vez
//   npm run whatsapp:diagnostico            diagnóstico de Meta de solo lectura
//   npm run whatsapp:prueba [-- --enviar] [-- --destinatario +593…]
//       sin --enviar solo muestra el plan y el comando; nunca imprime secretos.
// Por defecto llama a http://127.0.0.1:3000 (cambiar con --url http://127.0.0.1:3100).
import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const [orden, ...resto] = process.argv.slice(2);
const opcion = (n) => {
  const i = resto.indexOf(n);
  return i >= 0 ? resto[i + 1] : undefined;
};
const base = opcion("--url") ?? "http://127.0.0.1:3000";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error(`Este script solo llama a una app local, no a ${base}.`);
const secreto = process.env.WA_PROGRAMADOR_SECRETO;
if (!secreto) throw new Error("Falta WA_PROGRAMADOR_SECRETO. Ejecuta `npm run db:env`.");
const rutas = { programador: "programador", diagnostico: "diagnostico", prueba: "prueba" };
if (!rutas[orden]) throw new Error("Uso: node scripts/whatsapp.mjs <programador|diagnostico|prueba> [--enviar] [--destinatario +593…] [--url …]");

const cuerpo = orden === "prueba" ? JSON.stringify({ enviar: resto.includes("--enviar"), destinatario: opcion("--destinatario") ?? null }) : undefined;
const respuesta = await fetch(`${base}/api/whatsapp/${rutas[orden]}`, {
  method: "POST",
  headers: { authorization: `Bearer ${secreto}`, "content-type": "application/json" },
  body: cuerpo,
});
const datos = await respuesta.json();
console.log(JSON.stringify(datos, null, 2));
if (!respuesta.ok) process.exitCode = 1;
