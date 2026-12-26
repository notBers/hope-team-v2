#!/usr/bin/env bash
# Repuebla la demostración en la base local. La contraseña se genera una vez y queda fuera de Git.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ "${PILA_NOMBRE:-}" = demo ] || { echo "Usa PILA_NOMBRE=demo: la base por defecto es la de pruebas SQL." >&2; exit 1; }
f=.env.demo
[ -f "$f" ] || (umask 077; echo "DEMO_CLAVE=Sendero-$(openssl rand -hex 4)" > "$f")
. "./$f"
{ echo 'begin;'; cat scripts/demo/limpiar.sql; sed "s/__CLAVE__/$DEMO_CLAVE/" scripts/demo/datos.sql; echo 'commit;'; } | scripts/pila-local/pila.sh psql -v ON_ERROR_STOP=1 -qX -f -
echo "Datos listos. Con la aplicación en marcha: scripts/demo/archivos.sh [url]"
