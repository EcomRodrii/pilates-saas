#!/usr/bin/env bash
# Pruebas del SQL propuesto contra una base DESECHABLE (nunca producción):
#   DB_URL=postgres://… docs/sql-propuesto/cola-tareas-pruebas.sh
# Crea las tablas, comprueba, reclama en paralelo y deshace todo.
set -euo pipefail
: "${DB_URL:?falta DB_URL (una base desechable)}"
case "$DB_URL" in *localhost*|*127.0.0.1*|*host=/*) ;; *) echo "solo contra una base local"; exit 1 ;; esac
aqui="$(cd "$(dirname "$0")" && pwd)"
q() { psql "$DB_URL" -v ON_ERROR_STOP=1 -qAt "$@"; }

socios="create table public.socios (id text, studio_id text, borrado_en timestamptz); create table public.webhook_events (id text primary key);"
printf 'begin;\n%s\n\\i %s/cola-tareas.sql\n\\i %s/cola-tareas-supresion.sql\n\\i %s/cola-tareas-pruebas.sql\nrollback;\n' "$socios" "$aqui" "$aqui" "$aqui" | q
echo "reglas: ok"

# Concurrencia real: hace falta confirmar la tabla; se borra al salir.
limpiar() {
  q -c "drop table if exists public.cola_tareas; drop function if exists public.cola_encolar(text,text,jsonb),
    public.cola_reclamar(text,int,int), public.cola_guardar_paso(uuid,uuid,text,jsonb,int), public.cola_completar(uuid,uuid),
    public.cola_soltar(uuid,uuid,int,boolean,boolean,text), public.cola_proximo_en_s(), public.cola_hay_lista(text), public.cola_sin(jsonb,text[]),
    public.cola_olvidar_socias(text,text[]), public.cola_caducar(text,int), public.cola_recuento(jsonb);" >/dev/null
}
[ "$(q -c "select to_regclass('public.cola_tareas') is null")" = t ] || { echo "cola_tareas ya existe: no la toco"; exit 1; }
trap limpiar EXIT
q -f "$aqui/cola-tareas.sql" >/dev/null
q -c "select public.cola_encolar('v', 'e' || n, '{}') from generate_series(1, 20) n" >/dev/null
salida="$(mktemp)"
for _ in $(seq 1 12); do q -c "select public.cola_reclamar('v', 3, 600)->>'id'" >>"$salida" & done
wait
total="$(grep -c . "$salida" || true)"; distintas="$(grep . "$salida" | sort -u | wc -l | tr -d ' ')"
rm -f "$salida"
[ "$total" = 3 ] && [ "$distintas" = 3 ] || { echo "concurrencia: reclamadas $total, distintas $distintas (esperado 3 y 3)"; exit 1; }
echo "concurrencia: ok"

# Carrera supresión / guardado, con la escritura del ejecutor aún sin confirmar:
# la supresión espera a la fila y limpia también lo que acaba de guardarse.
q -c "delete from public.cola_tareas; select public.cola_encolar('r', 'e1', '{\"studioId\":\"s1\"}')" >/dev/null
IFS='|' read -r id ficha <<<"$(q -c "select t->>'id', t->>'ficha' from public.cola_reclamar('r', 3, 600) t")"
q -c "begin; select public.cola_guardar_paso('$id', '$ficha', 'valorar-c-a1', '{\"v\":1}', 600); select pg_sleep(1); commit" >/dev/null &
sleep 0.3
q -c "select public.cola_olvidar_socias('s1', array['a1'])" >/dev/null
wait
quedan="$(q -c "select (pasos::text like '%a1%')::int || '|' || estado from public.cola_tareas where id = '$id'")"
[ "$quedan" = "0|pendiente" ] || { echo "carrera: quedó $quedan"; exit 1; }
[ "$(q -c "select public.cola_guardar_paso('$id', '$ficha', 'valorar-c-a1', '{}', 600)")" = f ] || { echo "carrera: la ficha vieja volvió a escribir"; exit 1; }
echo "supresión en carrera: ok"

# Carrera supresión / constancia: la ficha se está suprimiendo (sin confirmar) y llega
# quien quiere crearla. Espera, y al confirmar no crea nada.
[ "$(q -c "select to_regclass('public.socios') is null and to_regclass('public.webhook_events') is null")" = t ] || { echo "hay socios o webhook_events: no los toco"; exit 1; }
limpiar_supresion() {
  q -c "drop table if exists public.socios, public.webhook_events; drop function if exists public.cola_al_suprimir_socia(), public.cola_no_recrear_constancia();" >/dev/null
  limpiar
}
trap limpiar_supresion EXIT
q -c "$socios insert into public.socios values ('a1','s1',null)" >/dev/null
q -f "$aqui/cola-tareas-supresion.sql" >/dev/null
q -c "begin; update public.socios set borrado_en = now() where id = 'a1'; select pg_sleep(1); commit" >/dev/null &
sleep 0.3
q -c "insert into public.webhook_events values ('valoracion:ses:a1')" >/dev/null
wait
[ "$(q -c "select count(*) from public.webhook_events")" = 0 ] || { echo "carrera: la constancia reapareció"; exit 1; }
# Al revés: se crea primero y la supresión, al confirmar, se la lleva.
q -c "update public.socios set borrado_en = null; begin; insert into public.webhook_events values ('valoracion:ses:a1'); select pg_sleep(1); commit" >/dev/null &
sleep 0.3
q -c "update public.socios set borrado_en = now() where id = 'a1'" >/dev/null
wait
[ "$(q -c "select count(*) from public.webhook_events")" = 0 ] || { echo "carrera inversa: quedó la constancia"; exit 1; }
echo "constancia en carrera: ok"
