// Ajustes a @supabase/lite para que la API local responda como PostgREST en lo que la aplicación usa.
// Se aplican al instalar la pila; repetirlos no cambia nada. Uso: node parches.mjs <carpeta de la pila>
import { readFileSync, writeFileSync } from "node:fs";

const base = `${process.argv[2]}/node_modules/@supabase/lite/dist`;

function parchar(archivo, marca, buscar, cambiar) {
  const ruta = `${base}/${archivo}`;
  const texto = readFileSync(ruta, "utf8");
  if (texto.includes(marca)) return;
  const nuevo = texto.replace(buscar, cambiar);
  if (nuevo === texto) throw new Error(`No se pudo ajustar ${archivo}: revisa la versión de @supabase/lite.`);
  writeFileSync(ruta, nuevo);
}

// Los argumentos jsonb de las funciones llegan ya como texto JSON: sin esto se
// codifican dos veces y la base recibe una cadena en lugar de una lista u objeto.
parchar(
  "db/postgres/PostgresConnection.js",
  "/*hope-jsonb*/",
  /serialize:(\w+)=>JSON\.stringify\(\1\),parse:(\w+)=>JSON\.parse\(\2\)/g,
  'serialize:$1=>/*hope-jsonb*/typeof $1=="string"&&/^[[{]/.test($1)?$1:JSON.stringify($1),parse:$2=>JSON.parse($2)',
);

// Los errores de negocio (P0001, HTM01, HTM02) conservan su código y su mensaje;
// sin esto salen como error 500 genérico y la pantalla no puede explicarlos.
parchar(
  "index.js",
  "/*hope-errores*/",
  /if\((\w+)\?\.code==="42501"\)\{let (\w+)=(.{1,60}?);return (\w+)\(\2,"42501",/,
  'if(/*hope-errores*//^(P0001|HTM\\d\\d)$/.test($1?.code))return $4(400,$1.code,$1.message,$1.detail??null,$1.hint??null);if($1?.code==="42501"){let $2=$3;return $4($2,"42501",',
);
