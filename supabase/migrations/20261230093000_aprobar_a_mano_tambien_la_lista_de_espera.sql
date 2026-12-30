-- «Aprobar cada reserva a mano» (`requiere_aprobacion`, del estudio o de la actividad) frenaba las reservas nuevas, pero la
-- lista de espera la esquivaba: al liberarse una plaza, la primera subía CONFIRMADA sin que nadie la aprobara.
--
-- Ahora, donde se aprueba a mano, nadie sube solo: quien espera SIGUE esperando, con su puesto, su pago y su bono intactos, y
-- la plaza la da el estudio con «Ofrecer plaza» (que llama a `promocionar_siguiente_espera` directamente: esa pulsación ES la
-- aprobación). Con el ajuste apagado, como está de serie, no cambia nada.
--
-- No toca ninguna fila. Una oferta ya hecha se puede aceptar igual que antes: `aceptar_oferta_lista_espera` no se cambia.

create or replace function public.promocionar_espera_automatica(p_studio_id text, p_sesion_id text, p_plazo_minutos integer)
 returns table(promovida_socio_id text, oferta_socio_id text, oferta_expira_en timestamp with time zone)
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
begin
  -- La misma herencia que `heredaOverride` en el servidor: manda la actividad y, si no dice nada, el estudio.
  if exists (
    select 1 from public.sesiones s
      join public.studios st on st.id = s.studio_id
      left join public.tipos_clase tc on tc.id = s.tipo_clase_id and tc.studio_id = s.studio_id
     where s.id = p_sesion_id and s.studio_id = p_studio_id
       and coalesce(tc.requiere_aprobacion, st.requiere_aprobacion, false)
  ) then
    return query select null::text, null::text, null::timestamptz;
    return;
  end if;

  return query
    select pse.promovida_socio_id, pse.oferta_socio_id, pse.oferta_expira_en
      from public.promocionar_siguiente_espera(p_studio_id, p_sesion_id, p_plazo_minutos) as pse;
end;
$function$;

revoke execute on function public.promocionar_espera_automatica(text, text, integer) from public, anon, authenticated;
grant execute on function public.promocionar_espera_automatica(text, text, integer) to service_role;

-- Las cuatro que suben a alguien sin que nadie lo pida pasan por ella. Se parchea la definición viva (no se copia la
-- función); si la llamada no está exactamente una vez, falla y no se aplica nada.
do $mig$
declare
  c_antes constant text := 'from public.promocionar_siguiente_espera(';
  c_ahora constant text := 'from public.promocionar_espera_automatica(';
  v_firma text;
  v_def text;
begin
  foreach v_firma in array array[
    'public.cancelar_reserva_plaza(text,text,text,boolean)',
    'public.expirar_oferta_lista_espera(text,text)',
    'public.promocionar_espera_de_sesion(text,text)',
    'public.revertir_compra_de_clase(text,text)'
  ] loop
    v_def := pg_get_functiondef(v_firma::regprocedure);
    if length(v_def) - length(replace(v_def, c_antes, '')) <> length(c_antes) then
      raise exception '% no es la esperada', v_firma;
    end if;
    execute replace(v_def, c_antes, c_ahora);
  end loop;
end
$mig$;

-- Que no quede ninguna otra vía automática, y que los permisos sigan como estaban.
do $$
declare
  v_otras text;
  v_firma text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_otras
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname <> 'promocionar_espera_automatica'
     and p.prosrc ~* '(from|perform|select)\s+(public\.)?promocionar_siguiente_espera\s*\(';
  if v_otras is not null then
    raise exception 'Todavía suben a alguien sin mirar si se aprueba a mano: %', v_otras;
  end if;

  foreach v_firma in array array[
    'public.promocionar_espera_automatica(text,text,integer)',
    'public.cancelar_reserva_plaza(text,text,text,boolean)',
    'public.expirar_oferta_lista_espera(text,text)',
    'public.promocionar_espera_de_sesion(text,text)',
    'public.revertir_compra_de_clase(text,text)'
  ] loop
    if has_function_privilege('anon', v_firma, 'EXECUTE')
       or has_function_privilege('authenticated', v_firma, 'EXECUTE')
       or not has_function_privilege('service_role', v_firma, 'EXECUTE') then
      raise exception '%: permisos inesperados', v_firma;
    end if;
  end loop;
end $$;
