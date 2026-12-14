-- El objetivo mensual paga créditos solo por asistencias confirmadas (decisión del fundador, 14-dic-2026).
-- Antes una reserva CONFIRMADA con la clase ya pasada contaba, y podía cobrarse antes de marcarse la falta.
-- No toca créditos ya concedidos.
--
-- Mismo método que `20261020153140`: se reescribe la definición VIVA, comprobando el texto esperado y
-- que los permisos de las tres roles no cambian.

do $mig$
declare
  v_firma constant text := 'public.otorgar_credito_disparador(text,text,text,text,text)';
  v_viejo constant text := 'and (r.estado = ''ASISTIDA'' or (r.estado = ''CONFIRMADA'' and s.inicio < now()));';
  v_def text;
  v_antes jsonb;
  v_despues jsonb;
begin
  v_antes := jsonb_build_array(
    has_function_privilege('anon', v_firma::regprocedure, 'EXECUTE'),
    has_function_privilege('authenticated', v_firma::regprocedure, 'EXECUTE'),
    has_function_privilege('service_role', v_firma::regprocedure, 'EXECUTE'));

  v_def := pg_get_functiondef(v_firma::regprocedure);
  if (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo) <> 1 then
    raise exception 'otorgar_credito_disparador: la rama OBJETIVO_MENSUAL ya no es la esperada; no se toca nada';
  end if;
  execute replace(v_def, v_viejo, 'and r.estado = ''ASISTIDA'';');

  v_despues := jsonb_build_array(
    has_function_privilege('anon', v_firma::regprocedure, 'EXECUTE'),
    has_function_privilege('authenticated', v_firma::regprocedure, 'EXECUTE'),
    has_function_privilege('service_role', v_firma::regprocedure, 'EXECUTE'));
  if v_antes <> v_despues then
    raise exception 'los permisos de otorgar_credito_disparador han cambiado: antes % · después %', v_antes, v_despues;
  end if;
end
$mig$;
