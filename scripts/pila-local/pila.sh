#!/usr/bin/env bash
# Pila local sin Docker: PostgreSQL 17 + API compatible con Supabase.
#   pila.sh iniciar | detener | reset [--sin-datos] | sql <archivo> | psql | prueba [archivos]
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
export PILA_DIR="${PILA_DIR:-$([ -d /home/claude/tools/stack ] && echo /home/claude/tools/stack || echo "$HOME/.pila-hope")}"
PG="$PILA_DIR/node_modules/@embedded-postgres/linux-x64/native"
export LD_LIBRARY_PATH="$PG/lib" PGPASSWORD=postgres
# Con PILA_NOMBRE se levanta una segunda base aislada (por ejemplo, demo), en otros puertos.
NOMBRE="${PILA_NOMBRE:-}"; DATOS="$PILA_DIR/datos$NOMBRE"; export PILA_ALMACEN="$PILA_DIR/almacen$NOMBRE"
# e2e tiene sus propios puertos para correr a la vez que la base de desarrollo y la de demostración.
case "$NOMBRE" in
  "") PG_PUERTO=54322; PUERTO=54321 ;;
  e2e) PG_PUERTO=56322; PUERTO=56321 ;;
  *) PG_PUERTO=55322; PUERTO=55321 ;;
esac
export PUERTO
export DB_URL="postgresql://postgres:postgres@127.0.0.1:$PG_PUERTO/postgres"
como() { if [ "$(id -u)" = 0 ]; then setpriv --reuid=postgres --regid=postgres --init-groups env LD_LIBRARY_PATH="$PG/lib" "$@"; else "$@"; fi; }
sqlf() { psql "$DB_URL" -v ON_ERROR_STOP=1 -qX "$@"; }
claves() {
  local f="$PILA_DIR/claves.env"
  [ -f "$f" ] || (umask 077; { echo "CLAVE_PUBLICA=sb_publishable_$(openssl rand -hex 16)"; echo "CLAVE_SECRETA=sb_secret_$(openssl rand -hex 24)"; echo "JWT_SECRETO=$(openssl rand -hex 32)"; } > "$f")
  set -a; . "$f"; set +a
}
instalar() {
  mkdir -p "$PILA_DIR"; cd "$PILA_DIR"; [ -f package.json ] || echo '{"name":"pila-hope","private":true}' > package.json
  [ -d "$PG" ] || npm i --no-audit --no-fund @supabase/lite@0.11.0 @embedded-postgres/linux-x64@17.12.0-beta.19 postgres
  node -e 'for (const {source,target} of require(process.argv[1]+"/pg-symlinks.json")) { const fs=require("fs"),p=require("path"),t=p.join(process.argv[1],"..",target.replace(/^native\//,"native/")); if(!fs.existsSync(t)) try{fs.symlinkSync(p.relative(p.dirname(t),p.join(process.argv[1],"..",source)),t)}catch{} }' "$PG" || true
  # Un índice único parcial no hace que la relación sea de uno a uno: así lo entiende PostgREST y así debe leerlo la pila local.
  sed -i 's/idx.indisunique = true$/idx.indisunique = true AND idx.indpred IS NULL/' node_modules/@supabase/lite/dist/db/postgres/PostgresConnection.js
  node "$RAIZ/scripts/pila-local/parches.mjs" "$PILA_DIR"
  pgtap
  cd "$RAIZ"
}
# Los binarios incrustados no traen pgTAP. Es solo SQL: se copia del paquete del sistema (postgresql-16-pgtap).
pgtap() {
  local destino="$PG/share/postgresql/extension" control
  [ -f "$destino/pgtap.control" ] && return
  for control in /usr/share/postgresql/*/extension/pgtap.control; do
    [ -f "$control" ] && cp "$(dirname "$control")"/pgtap* "$destino/" && return
  done
}
api() {
  claves; [ -f "$PILA_DIR/api$NOMBRE.pid" ] && kill "$(cat "$PILA_DIR/api$NOMBRE.pid")" 2>/dev/null || true
  sleep 0.4
  EXPERIMENTAL_STORAGE= nohup node "$RAIZ/scripts/pila-local/servidor.mjs" > "$PILA_DIR/api$NOMBRE.log" 2>&1 & echo $! > "$PILA_DIR/api$NOMBRE.pid"
  for _ in $(seq 60); do curl -sf http://127.0.0.1:$PUERTO/salud >/dev/null && return; sleep 0.25; done
  tail -20 "$PILA_DIR/api$NOMBRE.log"; exit 1
}
pginiciar() {
  if [ ! -d "$DATOS" ]; then
    mkdir -p "$DATOS"; chmod 700 "$DATOS"; [ "$(id -u)" = 0 ] && chown postgres:postgres "$DATOS"
    echo postgres > /tmp/pw.$$; chmod 644 /tmp/pw.$$
    como "$PG/bin/initdb" -D "$DATOS" -U postgres --pwfile=/tmp/pw.$$ -A scram-sha-256 -E UTF8 --locale=C.UTF-8 >/dev/null; rm /tmp/pw.$$
  fi
  como "$PG/bin/pg_ctl" -D "$DATOS" status >/dev/null 2>&1 || como "$PG/bin/pg_ctl" -D "$DATOS" -w -l "$DATOS/pg.log" -o "-p $PG_PUERTO -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c max_connections=120 -c fsync=off" start >/dev/null
}
migrar() {
  sqlf -c "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text primary key, name text)"
  for f in "$RAIZ"/supabase/migrations/*.sql; do
    local v; v="$(basename "$f" | cut -d_ -f1)"
    [ "$(sqlf -Atc "select 1 from supabase_migrations.schema_migrations where version='$v'")" = 1 ] && continue
    { echo "begin;"; cat "$f"; echo; echo "insert into supabase_migrations.schema_migrations (version, name) values ('$v', '$(basename "$f" .sql)'); commit;"; } | sqlf -f - >/dev/null || { echo "Falló $(basename "$f")"; exit 1; }
  done
}
case "${1:-}" in
  iniciar) instalar; pginiciar; sqlf -f "$RAIZ/scripts/pila-local/roles.sql" >/dev/null 2>&1; api; migrar; api; echo "Lista" ;;
  detener) kill "$(cat "$PILA_DIR/api$NOMBRE.pid")" 2>/dev/null || true; como "$PG/bin/pg_ctl" -D "$DATOS" -m fast stop ;;
  reset)
    pginiciar; kill "$(cat "$PILA_DIR/api$NOMBRE.pid" 2>/dev/null)" 2>/dev/null || true
    psql "${DB_URL%/postgres}/template1" -qXc "drop database if exists postgres with (force)" -c "create database postgres" 2>/dev/null
    rm -rf "$PILA_ALMACEN"; sqlf -f "$RAIZ/scripts/pila-local/roles.sql" >/dev/null 2>&1
    api; migrar; [ "${2:-}" = --sin-datos ] || sqlf -f "$RAIZ/supabase/seed.sql" >/dev/null; api; echo "Base reiniciada" ;;
  migrar) migrar; api ;;
  api) api ;;
  entorno) claves; echo "$CLAVE_PUBLICA $CLAVE_SECRETA" ;;
  prueba) shift; python3 "$RAIZ/scripts/pila-local/pruebas.py" "$@" ;;
  psql) shift; psql "$DB_URL" "$@" ;;
  *) echo "Uso: pila.sh iniciar|detener|reset|migrar|api|psql"; exit 1 ;;
esac
