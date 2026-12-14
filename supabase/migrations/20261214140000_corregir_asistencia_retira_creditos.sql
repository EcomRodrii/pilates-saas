-- Si una asistencia se corrige (la reserva deja de estar ASISTIDA), se retiran los créditos que dio.
-- Un trigger y no código de cada camino: deshacen el panel, la instructora y el webhook de plataformas.
--
-- Mismo criterio que la devolución de una renovación (`sincronizar_creditos_renovacion`): se quita la
-- marca de idempotencia (así volver a marcar la asistencia los concede otra vez), baja `total_ganado`
-- (nunca se ganaron), y lo ya gastado queda por compensar, sin saldo negativo.
--
-- Solo los créditos de ASISTENCIA_CLASE. Logros, retos, semana completa, objetivo y referido no se tocan.

create or replace function public.reservas_retirar_creditos_asistencia()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public', 'pg_temp'
as $function$
declare
  v_accion record;
  v_creditos int;
  v_saldo int;
  v_quita int;
begin
  select ra.id, ra.socio_id, ra.creado_en into v_accion
    from reward_actions ra
   where ra.studio_id = old.studio_id and ra.trigger = 'ASISTENCIA_CLASE' and ra.ref_id = old.id;
  if not found then
    return null;
  end if;

  select coalesce(sum(rh.creditos), 0) into v_creditos
    from reward_history rh where rh.action_id = v_accion.id and rh.studio_id = old.studio_id;

  delete from reward_history rh where rh.action_id = v_accion.id and rh.studio_id = old.studio_id;
  delete from reward_actions ra where ra.id = v_accion.id;

  if v_creditos <= 0 or v_accion.socio_id is null then
    return null;
  end if;

  select mc.saldo into v_saldo from member_credits mc
   where mc.socio_id = v_accion.socio_id and mc.studio_id = old.studio_id
   for update;
  if not found then
    return null;
  end if;
  v_quita := least(greatest(v_saldo, 0), v_creditos);

  -- Si caducaron después de concederse, ya salieron del saldo: no se quitan (ni se deben) otra vez.
  if exists (
    select 1 from credit_transactions ct
     where ct.studio_id = old.studio_id and ct.socio_id = v_accion.socio_id
       and ct.tipo = 'CADUCIDAD' and ct.creado_en > v_accion.creado_en
  ) then
    update member_credits mc
       set total_ganado = greatest(0, mc.total_ganado - v_creditos), actualizado_en = now()
     where mc.socio_id = v_accion.socio_id and mc.studio_id = old.studio_id;
    return null;
  end if;

  update member_credits mc
     set saldo = mc.saldo - v_quita,
         total_ganado = greatest(0, mc.total_ganado - v_creditos),
         creditos_por_compensar = mc.creditos_por_compensar + (v_creditos - v_quita),
         actualizado_en = now()
   where mc.socio_id = v_accion.socio_id and mc.studio_id = old.studio_id;

  insert into credit_transactions (id, studio_id, socio_id, tipo, creditos, descripcion, ref_id, creado_en)
  values (
    'ctx-rev-' || substr(md5(old.id || '|' || clock_timestamp()::text || '|' || random()::text), 1, 20),
    old.studio_id, v_accion.socio_id, 'REVERSION', -v_creditos,
    format('Asistencia corregida: se retiran %s créditos', v_creditos),
    old.id, now()
  );
  return null;
end;
$function$;

revoke all on function public.reservas_retirar_creditos_asistencia() from public, anon, authenticated;

drop trigger if exists reservas_retirar_creditos_asistencia on public.reservas;
create trigger reservas_retirar_creditos_asistencia
  after update of estado on public.reservas
  for each row
  when (old.estado = 'ASISTIDA' and new.estado is distinct from 'ASISTIDA')
  execute function public.reservas_retirar_creditos_asistencia();

-- El descuento de lo que quedó por compensar ya no viene solo de renovaciones.
do $mig$
declare
  v_viejo constant text := 'de una renovación devuelta';
  v_def text := pg_get_functiondef('public.member_credits_deuda()'::regprocedure);
begin
  if position(v_viejo in v_def) = 0 then
    raise exception 'member_credits_deuda ya no es la esperada; no se toca nada';
  end if;
  execute replace(v_def, v_viejo, 'pendientes de compensar');
end
$mig$;

-- Conceder y corregir a la vez: la concesión bloquea la reserva hasta escribir su marca, así la
-- corrección espera y la ve (si no, podían quedar créditos sin asistencia).
do $mig$
declare
  v_firma constant text := 'public.otorgar_credito_disparador(text,text,text,text,text)';
  v_viejo constant text := 'where id = p_ref_id and socio_id = p_socio_id and studio_id = p_studio_id and estado = ''ASISTIDA''';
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
    raise exception 'otorgar_credito_disparador: la rama ASISTENCIA_CLASE ya no es la esperada; no se toca nada';
  end if;
  execute replace(v_def, v_viejo, v_viejo || ' for share');

  v_despues := jsonb_build_array(
    has_function_privilege('anon', v_firma::regprocedure, 'EXECUTE'),
    has_function_privilege('authenticated', v_firma::regprocedure, 'EXECUTE'),
    has_function_privilege('service_role', v_firma::regprocedure, 'EXECUTE'));
  if v_antes <> v_despues then
    raise exception 'los permisos de otorgar_credito_disparador han cambiado: antes % · después %', v_antes, v_despues;
  end if;
end
$mig$;
