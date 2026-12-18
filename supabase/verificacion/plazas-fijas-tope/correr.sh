#!/bin/sh
# Comprueba la app ANTES y DESPUÉS de la migración del tope de clases fijas, en un Supabase local DESECHABLE.
#
# Preparación (la misma del job `calidad-rls` de .github/workflows/ci.yml, con sus reordenados), añadiendo ANTES de
# `supabase start`:
#     mv supabase/migrations/20261217030000_plazas_fijas_tope_explicito.sql /tmp/
# y exportando las SUPABASE_LOCAL_* de `supabase status -o env`.
#
# Uso, desde la raíz del repo:
#     sh supabase/verificacion/plazas-fijas-tope/correr.sh /tmp/20261217030000_plazas_fijas_tope_explicito.sql
set -eu
MIGRACION="$1"
case "$SUPABASE_LOCAL_DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Solo contra un Supabase local." >&2; exit 1 ;; esac

flujos() { FASE="$1" npx -y tsx@4 --import ./scripts/register-test-hooks.mjs --test supabase/verificacion/plazas-fijas-tope/compat.test.ts; }

flujos antes
psql "$SUPABASE_LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f "$MIGRACION"
psql "$SUPABASE_LOCAL_DB_URL" -c "notify pgrst, 'reload schema'"
sleep 5
flujos despues
