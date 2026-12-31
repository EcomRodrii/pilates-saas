#!/usr/bin/env bash
# Deja las migraciones del checkout efímero aplicables desde cero. Son los mismos pasos del job `calidad-rls` de ci.yml,
# donde cada uno está explicado. SOLO para un runner: renombra y borra ficheros del checkout.
set -euo pipefail
[ "${CI:-}" = true ] || { echo "Solo en CI"; exit 1; }
cd supabase
mv migrations/20260725170000_panel_interno.sql migrations/01340_panel_interno.sql
mv migrations/20260729161000_tiene_consentimiento_salud_revoca_anon.sql migrations/20260804201831_tiene_consentimiento_salud_revoca_anon.sql
rm migrations/20260819211544_respaldo_sereno_studio1_rls.sql migrations/20260918000200_pay4_cobros_intentos.sql
sed -i \
  -e '/^revoke execute on function public\.reservar_plaza(text, text, text, text, boolean, boolean, text, boolean, boolean) from public, anon, authenticated;$/d' \
  -e '/^grant execute on function public\.reservar_plaza(text, text, text, text, boolean, boolean, text, boolean, boolean) to service_role, postgres;$/d' \
  migrations/20260919074101_reservar_plaza_una_sola_firma_y_entitlement_sin_js.sql
mv seed.sql seed.sql.deshabilitado-en-ci
