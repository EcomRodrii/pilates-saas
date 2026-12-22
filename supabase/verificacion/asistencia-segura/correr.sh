#!/bin/sh
# Ensayo de despliegue de 20261221130000 (asistencia segura) en un Supabase local DESECHABLE: orden migración →
# código, orden inverso, ventana entre aplicar y fusionar, reversión y reaplicación. Ver ensayo.ts.
#
# Preparación: la misma del job `calidad-rls` de .github/workflows/ci.yml (con sus reordenados), apartando ANTES de
# `supabase start` la migración que se ensaya:
#     mv supabase/migrations/20261221130000_asistencia_segura.sql /tmp/
# Para el modo `sin-creditos`, aparta también la de créditos:
#     mv supabase/migrations/20261214140000_corregir_asistencia_retira_creditos.sql /tmp/
# Exporta las SUPABASE_LOCAL_* de `supabase status -o env`. El código «de producción» es un checkout de `main` con
# su node_modules (p. ej. `git worktree add --detach ../main origin/main && ln -s "$PWD/node_modules" ../main/`).
#
# Uso, desde la raíz del repo:
#     sh supabase/verificacion/asistencia-segura/correr.sh produccion   /tmp/20261221130000_asistencia_segura.sql ../main
#     sh supabase/verificacion/asistencia-segura/correr.sh sin-creditos /tmp/20261221130000_asistencia_segura.sql /tmp/20261214140000_corregir_asistencia_retira_creditos.sql
set -eu
MODO="$1"; MIGRACION="$2"
case "$SUPABASE_LOCAL_DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Solo contra un Supabase local." >&2; exit 1 ;; esac
export NEXT_PUBLIC_SUPABASE_URL="$SUPABASE_LOCAL_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$SUPABASE_LOCAL_ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_LOCAL_SERVICE_ROLE_KEY"
AQUI="$(pwd)"
DIR="$AQUI/supabase/verificacion/asistencia-segura"
TMP="$(mktemp -d)"

sql() { psql "$SUPABASE_LOCAL_DB_URL" -v ON_ERROR_STOP=1 -q "$@"; }
recargar() { sql -c "notify pgrst, 'reload schema'"; sleep 5; }
huella() { psql "$SUPABASE_LOCAL_DB_URL" -At -F' ' -f "$DIR/huella.sql" > "$1"; }
ensayo() {
  if ESCENARIO="$1" node --import "$2/scripts/register-test-hooks.mjs" --experimental-strip-types "$DIR/ensayo.ts" > "$TMP/$1.json" 2> "$TMP/$1.err"; then
    grep -E '^(✔|✘|[a-z-]+: [0-9])' "$TMP/$1.json"
  else
    grep -E '^(✔|✘|[a-z-]+: [0-9])' "$TMP/$1.json" || tail -n 5 "$TMP/$1.err"; echo "✘ el escenario $1 falla (detalle en $TMP)"; exit 1
  fi
}

if [ "$MODO" = "produccion" ]; then
  PRODUCCION="$3"
  huella "$TMP/huella-antes.txt"
  ensayo hoy "$PRODUCCION"
  ensayo orden-inverso "$AQUI"
  sql -f "$MIGRACION"; recargar
  ensayo ventana "$PRODUCCION"
  ensayo correcto "$AQUI"
  # Reversión: primero el código (aquí basta con volver a lanzar el de producción), después el SQL.
  sql -f "$DIR/revertir.sql"
  sql -c "alter table public.reservas drop column asistencia_correccion; alter table public.studios drop column penalizar_no_show_automatico;"
  recargar
  huella "$TMP/huella-revertida.txt"
  diff "$TMP/huella-antes.txt" "$TMP/huella-revertida.txt" && echo "✔ reversión: esquema idéntico al de antes de aplicar"
  ensayo hoy "$PRODUCCION"
  sql -f "$MIGRACION"; recargar
  ensayo correcto "$AQUI"
elif [ "$MODO" = "sin-creditos" ]; then
  CREDITOS="$3"
  sql -f "$MIGRACION"; recargar
  ensayo sin-creditos "$AQUI"
  sql -f "$CREDITOS"; recargar
  ensayo correcto "$AQUI"
else
  echo "Modo desconocido: $MODO (produccion | sin-creditos)" >&2; exit 1
fi
echo "Resultados completos en $TMP"
