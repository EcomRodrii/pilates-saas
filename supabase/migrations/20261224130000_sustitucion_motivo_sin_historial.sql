-- A quien nunca ha hecho una sustitución se le decía «hace semanas que no sustituye». Solo cambia el MOTIVO: la
-- puntuación (+5 en los dos casos) y el orden quedan igual. Se parchea la definición vigente para no deshacer lo que
-- otras migraciones le hayan puesto (`da_clases`); si el texto esperado no está una sola vez, falla.

set lock_timeout = '5s';

do $mig$
declare
  v_def text := pg_get_functiondef('public.rankear_candidatas(text, text)'::regprocedure);
  v_patron constant text := $p$CASE WHEN o\.ult_sust IS NULL OR o\.ult_sust < now\(\) - interval '21 days'\s+THEN ARRAY\['hace semanas que no sustituye'\] ELSE ARRAY\[\]::text\[\] END$p$;
  v_veces int;
begin
  if position('todavía no ha hecho ninguna sustitución' in v_def) > 0 then return; end if;
  select count(*) into v_veces from regexp_matches(v_def, v_patron, 'g');
  if v_veces <> 1 then
    raise exception 'rankear_candidatas: esperaba 1 motivo de «hace semanas» y hay %', v_veces;
  end if;
  execute regexp_replace(v_def, v_patron, $n$CASE WHEN o.ult_sust IS NULL THEN ARRAY['todavía no ha hecho ninguna sustitución'] WHEN o.ult_sust < now() - interval '21 days' THEN ARRAY['hace semanas que no sustituye'] ELSE ARRAY[]::text[] END$n$);
end
$mig$;
