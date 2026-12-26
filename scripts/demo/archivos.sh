#!/usr/bin/env bash
# Sube las imágenes de muestra que faltan. Requiere DEMO_ACTIVA=1 en el servidor.
set -euo pipefail
cd "$(dirname "$0")/../.."
. ./.env.local
curl -sS --fail-with-body -X POST -H "Authorization: Bearer $PROGRAMADOR_EMISION_SECRETO" "${1:-http://127.0.0.1:3000}/api/demo/archivos"; echo
