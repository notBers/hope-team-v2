#!/usr/bin/env bash
# Pruebas de navegador de punta a punta: base propia (PILA_NOMBRE=e2e) recién poblada,
# compilación aparte (.next-e2e) y servidor en el puerto 3200. No toca .env.local ni .next.
#   scripts/e2e.sh [opciones de playwright]     E2E_SIN_COMPILAR=1 reutiliza la compilación.
set -euo pipefail
cd "$(dirname "$0")/.."
export PILA_NOMBRE=e2e NEXT_DIST_DIR=.next-e2e
scripts/pila-local/pila.sh iniciar
scripts/pila-local/pila.sh reset --sin-datos
scripts/demo/poblar.sh

# Las variables del entorno mandan sobre cualquier .env.local que exista.
read -r publica secreta <<<"$(scripts/pila-local/pila.sh entorno)"
export SUPABASE_URL=http://127.0.0.1:56321 SUPABASE_PUBLISHABLE_KEY="$publica" SUPABASE_SECRET_KEY="$secreta"
PROGRAMADOR_EMISION_SECRETO="$(openssl rand -hex 32)"
WA_APP_SECRET="$(openssl rand -hex 32)"
WA_VERIFY_TOKEN="$(openssl rand -hex 32)"
WA_PROGRAMADOR_SECRETO="$(openssl rand -hex 32)"
export PROGRAMADOR_EMISION_SECRETO WA_APP_SECRET WA_VERIFY_TOKEN WA_PROGRAMADOR_SECRETO WA_TEST_PHONE_NUMBER_ID=0 WHATSAPP_ACTIVO=1 DEMO_ACTIVA=1

if [ -z "${E2E_SIN_COMPILAR:-}" ]; then
  # Next anota la carpeta de compilación en estos dos archivos: se dejan como estaban.
  respaldo="$(mktemp -d)"
  cp tsconfig.json "$respaldo/"
  [ ! -f next-env.d.ts ] || cp next-env.d.ts "$respaldo/"
  restaurar() { cp "$respaldo"/* . && rm -rf "$respaldo"; }
  trap restaurar EXIT
  npx next build
  restaurar
  trap - EXIT
fi

# En CI se usa el Chromium que instala Playwright; en una máquina de trabajo, el Chrome del sistema si está.
[ -n "${CI:-}${PLAYWRIGHT_CHROMIUM_EXECUTABLE:-}" ] || [ ! -x /usr/bin/google-chrome ] || export PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome
exec npx playwright test "$@"
