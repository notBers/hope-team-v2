// Ejecuta una vez el programador de emisión contra la app local, como lo haría
// la tarea programada del servidor. Uso: npm run programador:emision [-- URL]
// Por defecto llama a http://127.0.0.1:3000. Lee el secreto de .env.local.
import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const secreto = process.env.PROGRAMADOR_EMISION_SECRETO;
if (!secreto) throw new Error("Falta PROGRAMADOR_EMISION_SECRETO. Ejecuta `npm run db:env`.");
const base = process.argv[2] ?? "http://127.0.0.1:3000";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error(`Este ensayo solo llama a una app local, no a ${base}.`);

const respuesta = await fetch(`${base}/api/programador/emision`, { method: "POST", headers: { authorization: `Bearer ${secreto}` } });
const cuerpo = await respuesta.json();
console.log(JSON.stringify(cuerpo, null, 2));
if (!respuesta.ok) process.exitCode = 1;
