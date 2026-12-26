#!/usr/bin/env bash
# Escribe .env.local para la pila local. Los secretos son aleatorios y no salen de esta máquina.
set -euo pipefail
cd "$(dirname "$0")/../.."
read -r publica secreta <<<"$(scripts/pila-local/pila.sh entorno)"
umask 077
cat > .env.local <<EOF
SUPABASE_URL=http://127.0.0.1:${PUERTO_API:-54321}
SUPABASE_PUBLISHABLE_KEY=$publica
SUPABASE_SECRET_KEY=$secreta
PROGRAMADOR_EMISION_SECRETO=$(openssl rand -hex 32)
WA_APP_SECRET=$(openssl rand -hex 32)
WA_VERIFY_TOKEN=$(openssl rand -hex 32)
WA_PROGRAMADOR_SECRETO=$(openssl rand -hex 32)
WA_TEST_PHONE_NUMBER_ID=0
EOF
echo ".env.local listo"
