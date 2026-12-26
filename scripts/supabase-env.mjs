// Escribe .env.local ignorado por Git con las claves de la instancia LOCAL.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const salida = execFileSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8" });
const estado = JSON.parse(salida.slice(salida.indexOf("{")));
const url = estado.API_URL;
const clave = estado.PUBLISHABLE_KEY ?? estado.ANON_KEY;
const clavePrivada = estado.SECRET_KEY ?? estado.SERVICE_ROLE_KEY;
if (!url || !clave || !clavePrivada) throw new Error("Supabase local no está iniciado. Ejecuta `npm run db:start`.");
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) throw new Error(`Se esperaba un Supabase local y se obtuvo ${url}.`);

// Secreto local del programador de emisión: se conserva si ya existe.
const previo = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
const secretoProgramador = /^PROGRAMADOR_EMISION_SECRETO=([0-9a-f]{64})$/m.exec(previo)?.[1] ?? randomBytes(32).toString("hex");

// WhatsApp (T025): se conservan las variables WA_* ya escritas (por ejemplo,
// las de la app de prueba de Meta). Si faltan, se generan valores locales
// aleatorios solo para firmar el webhook y llamar al programador en local;
// no son credenciales de Meta y no permiten enviar nada.
const lineasWa = previo.split("\n").filter((l) => /^WA_[A-Z_]+=/.test(l));
const tieneWa = (n) => lineasWa.some((l) => l.startsWith(`${n}=`));
for (const n of ["WA_APP_SECRET", "WA_VERIFY_TOKEN", "WA_PROGRAMADOR_SECRETO"]) {
  if (!tieneWa(n)) lineasWa.push(`${n}=${randomBytes(32).toString("hex")}`);
}

// El simulador firma eventos para un identificador ficticio que nunca se envía a Graph.
if (!tieneWa("WA_TEST_PHONE_NUMBER_ID") && !tieneWa("WA_TEST_TOKEN")) lineasWa.push("WA_TEST_PHONE_NUMBER_ID=0");

if (existsSync(".env.local")) chmodSync(".env.local", 0o600);
writeFileSync(
  ".env.local",
  `SUPABASE_URL=${url}\nSUPABASE_PUBLISHABLE_KEY=${clave}\nSUPABASE_SECRET_KEY=${clavePrivada}\nPROGRAMADOR_EMISION_SECRETO=${secretoProgramador}\n${lineasWa.join("\n")}\n`,
  { mode: 0o600 },
);
console.log(`.env.local apunta a ${url}`);
