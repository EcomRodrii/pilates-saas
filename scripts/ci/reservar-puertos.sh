#!/usr/bin/env bash
# Reserva puertos para que el sistema no los reparta a conexiones salientes.
#
#   scripts/ci/reservar-puertos.sh 54320-54329
#
# Los puertos del Supabase local (supabase/config.toml) caen dentro del rango que
# Linux usa para las conexiones salientes (32768-60999). A veces una de ellas se
# quedaba el 54322 y `supabase start` moría con «address already in use» antes de
# ejecutar un solo test de RLS: 3 veces entre el 22 y el 24-dic-2026.
#
# Reservar solo afecta al reparto AUTOMÁTICO; quien pide el puerto por su número
# (Docker) lo sigue obteniendo. SUMA a lo que ya hubiera reservado, nunca lo pisa.
# Si algo ya ocupa un puerto, dice quién: ni lo mata ni reintenta el arranque.
set -euo pipefail

nuevos="${1:?uso: reservar-puertos.sh <desde>-<hasta>}"
[[ "$nuevos" =~ ^[0-9]+-[0-9]+$ ]] || { echo "Rango no válido: $nuevos" >&2; exit 2; }
fichero="${RESERVADOS:-/proc/sys/net/ipv4/ip_local_reserved_ports}"
escribir() { if [ -w "$fichero" ]; then cat > "$fichero"; else sudo tee "$fichero" > /dev/null; fi; }

# «1,5-7» → un puerto por línea, ordenados y sin repetir.
expandir() {
  tr ',' '\n' | awk -F- 'NF && $1 != "" { h = ($2 == "" ? $1 : $2); for (p = $1; p <= h; p++) print p }' | sort -n -u
}

antes="$(tr -d '[:space:]' < "$fichero")"
printf '%s\n' "${antes:+$antes,}$nuevos" | escribir
despues="$(tr -d '[:space:]' < "$fichero")"

# Se relee lo que ha aceptado el sistema: tiene que ser exactamente la suma.
if [ "$(echo "${antes:+$antes,}$nuevos" | expandir)" != "$(echo "$despues" | expandir)" ]; then
  echo "La reserva no quedó como se pidió. Antes: «$antes» · pedido: «$nuevos» · ahora: «$despues»" >&2
  exit 1
fi
echo "Puertos reservados: «$antes» → «$despues»"

# Reservar no libera un puerto que ya estuviera cogido. Solo se avisa: puede
# soltarse antes de arrancar, y si no, `supabase start` falla igual que siempre,
# pero con el culpable escrito aquí.
if command -v ss > /dev/null; then
  ocupados="$(ss -Htanp 2>/dev/null | awk -v r="$nuevos" 'BEGIN { split(r, l, "-") } $1 != "TIME-WAIT" { n = split($4, d, ":"); if (d[n] >= l[1] + 0 && d[n] <= l[2] + 0) print }')"
  if [ -n "$ocupados" ]; then
    echo "::warning::Ya hay puertos de $nuevos en uso antes de arrancar Supabase (detalle en el log)"
    echo "$ocupados"
  fi
fi
