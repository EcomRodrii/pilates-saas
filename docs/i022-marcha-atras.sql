-- Marcha atrás de 20261224130000_sustitucion_motivo_sin_historial: vuelve el motivo anterior. No toca datos.
set lock_timeout = '5s';

do $mig$
declare
  v_def text := pg_get_functiondef('public.rankear_candidatas(text, text)'::regprocedure);
  v_nuevo constant text := $n$CASE WHEN o.ult_sust IS NULL THEN ARRAY['todavía no ha hecho ninguna sustitución'] WHEN o.ult_sust < now() - interval '21 days' THEN ARRAY['hace semanas que no sustituye'] ELSE ARRAY[]::text[] END$n$;
begin
  if position(v_nuevo in v_def) = 0 then
    raise exception 'rankear_candidatas no lleva el motivo de 20261224130000: no hay nada que deshacer';
  end if;
  execute replace(v_def, v_nuevo, $a$CASE WHEN o.ult_sust IS NULL OR o.ult_sust < now() - interval '21 days'
               THEN ARRAY['hace semanas que no sustituye'] ELSE ARRAY[]::text[] END$a$);
end
$mig$;
