-- «Semana completa»: la clave de la semana se exige en su forma canónica (YYYY-MM-DD).
-- Se reescribe la definición viva (mismo método que 20261020153140) y solo esa rama.
do $mig$
declare
  v_firma constant text := 'public.otorgar_credito_disparador(text,text,text,text,text)';
  v_viejo constant text := 'extract(isodow from v_lunes) <> 1';
  v_nuevo constant text := 'v_sufijo is distinct from to_char(v_lunes, ''YYYY-MM-DD'') or extract(isodow from v_lunes) <> 1';
  v_def text;
begin
  v_def := pg_get_functiondef(v_firma::regprocedure);
  if (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo) <> 1
     or position(v_nuevo in v_def) > 0 then
    raise exception 'otorgar_credito_disparador: la rama SEMANA_COMPLETA no es la esperada; no se toca nada';
  end if;
  execute replace(v_def, v_viejo, v_nuevo);
end
$mig$;
