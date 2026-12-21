-- ═══════════════════════════════════════════════════════════════════════════
-- Renovación MENSUAL atómica por recibo + entregas pendientes que repara el
-- conciliador. Solo añade: una columna, un índice parcial y una función.
--
-- Por qué:
--  · La extensión de `fecha_fin` y el snapshot de entrega eran dos escrituras
--    separadas desde el servidor. Si la primera entraba y la respuesta se perdía
--    (timeout, excepción), el recibo quedaba sin snapshot con el periodo YA
--    extendido; un reintento leería el vencimiento nuevo y sumaría OTRO periodo.
--    Ahora las dos cosas van en una transacción con el recibo bloqueado: es el
--    espejo de `renovar_bono_idempotente` para las cuotas mensuales.
--  · Un recibo ya COBRADO no vuelve a pasar por la entrega: cualquier
--    confirmación posterior (webhook, conciliador) responde «ya estaba». Si la
--    entrega no pudo decidirse (error de la base, la cuota cambiando a la vez),
--    se marca `entrega_pendiente_desde` y el conciliador horario la reintenta.
--    No se infiere de `entrega_tipo IS NULL`: eso incluiría recibos antiguos,
--    anteriores al snapshot, y reentregarlos duplicaría periodos.
-- ═══════════════════════════════════════════════════════════════════════════

-- `recibos` tiene tráfico continuo: si una transacción larga retiene la tabla, se
-- falla en 5 s en vez de dejar todas sus consultas encoladas detrás del ALTER.
set lock_timeout = '5s';

alter table public.recibos
  add column if not exists entrega_pendiente_desde timestamp with time zone;

comment on column public.recibos.entrega_pendiente_desde is
  'Cobro confirmado cuya entrega de renovación no pudo decidirse. La reintenta el conciliador (lib/billing/entregas-pendientes.ts) y la limpia al decidirla. Solo la escribe el servidor.';

create index if not exists recibos_entrega_pendiente_idx
  on public.recibos (entrega_pendiente_desde)
  where entrega_pendiente_desde is not null;

create or replace function public.extender_cuota_por_recibo(
  p_recibo_id text,
  p_studio_id text,
  p_estado_leido text,
  p_fin_leido date,
  p_fin_nuevo date
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_tipo text;
  v_aplicada boolean;
  v_sus text;
  v_estado_recibo text;
  v_estado text;
begin
  if not public.es_llamada_servicio() then raise exception 'NO_AUTORIZADO'; end if;
  if p_fin_nuevo is null then raise exception 'FIN_REQUERIDO'; end if;

  select r.entrega_tipo, r.entrega_aplicada, r.suscripcion_id, r.estado
    into v_tipo, v_aplicada, v_sus, v_estado_recibo
    from public.recibos r
   where r.id = p_recibo_id and r.studio_id = p_studio_id
   for update;
  if not found then return jsonb_build_object('resultado', 'SIN_RECIBO'); end if;
  -- Este recibo ya decidió su entrega (otra llamada llegó antes): no se repite.
  if v_tipo is not null then
    return jsonb_build_object('resultado', 'YA_DECIDIDO', 'aplicada', coalesce(v_aplicada, false));
  end if;
  if v_sus is null then return jsonb_build_object('resultado', 'SIN_SUSCRIPCION'); end if;
  -- El dinero tiene que seguir cobrado AHORA, con el recibo bloqueado: una devolución
  -- entre la lectura del servidor y esta llamada no puede llevarse un periodo extendido.
  if v_estado_recibo is distinct from 'COBRADO' then
    return jsonb_build_object('resultado', 'NO_COBRADO', 'estado_recibo', v_estado_recibo);
  end if;

  -- Una cuota PAUSADA sigue pausada: la pausa decide cuándo vuelve a estar activa.
  -- `baja_al_vencer = false`: una renovación cobrada significa que se queda.
  update public.suscripciones s
     set fecha_fin = p_fin_nuevo,
         estado = case when s.estado = 'PAUSADA' then 'PAUSADA' else 'ACTIVA' end,
         baja_al_vencer = false
   where s.id = v_sus and s.studio_id = p_studio_id
     and s.estado is not distinct from p_estado_leido
     and s.fecha_fin is not distinct from p_fin_leido
  returning s.estado into v_estado;
  -- La cuota cambió desde que se leyó: quien llama relee y recalcula.
  if not found then return jsonb_build_object('resultado', 'CAMBIO'); end if;

  update public.recibos
     set entrega_tipo = 'MENSUAL',
         entrega_aplicada = true,
         entrega_aplicada_en = now(),
         entrega_fecha_fin_antes = p_fin_leido,
         entrega_fecha_fin_despues = p_fin_nuevo,
         entrega_estado_antes = p_estado_leido,
         entrega_pendiente_desde = null
   where id = p_recibo_id and studio_id = p_studio_id;

  return jsonb_build_object('resultado', 'APLICADA', 'estado', v_estado);
end;
$function$;

revoke all on function public.extender_cuota_por_recibo(text, text, text, date, date) from public, anon, authenticated;
grant execute on function public.extender_cuota_por_recibo(text, text, text, date, date) to service_role;

-- Renovar A MANO (el panel escribe `fecha_fin`) mientras esta cuota tiene una renovación cobrada con la
-- entrega pendiente daría dos periodos por un cobro: el conciliador extiende después sobre la fecha ya
-- extendida. Mientras haya una marca, la fecha la decide el servidor. Solo para el navegador: el servidor
-- (service_role, funciones SECURITY DEFINER) no pasa por aquí.
create or replace function public.suscripciones_entrega_pendiente_trg()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  -- SECURITY DEFINER: aquí current_user es el dueño de la función, no quien llama. El rol del
  -- navegador (PostgREST hace SET ROLE) se lee del GUC `role`, que el cambio de definer no toca.
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.fecha_fin is distinct from old.fecha_fin and exists (
    select 1 from public.recibos r
     where r.studio_id = old.studio_id and r.suscripcion_id = old.id and r.entrega_pendiente_desde is not null
  ) then
    raise exception 'ENTREGA_RENOVACION_PENDIENTE' using errcode = '42501',
      hint = 'Esta cuota tiene una renovación cobrada que se está completando sola. Espera a que termine.';
  end if;
  return new;
end
$$;

revoke all on function public.suscripciones_entrega_pendiente_trg() from public, anon, authenticated;

drop trigger if exists trg_suscripciones_entrega_pendiente on public.suscripciones;
create trigger trg_suscripciones_entrega_pendiente
  before update of fecha_fin on public.suscripciones
  for each row execute function public.suscripciones_entrega_pendiente_trg();

-- Verificación: el estado FINAL, no lo que se escribió.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'recibos' and column_name = 'entrega_pendiente_desde'
  ) then
    raise exception 'falta recibos.entrega_pendiente_desde';
  end if;
  if has_function_privilege('anon', 'public.extender_cuota_por_recibo(text, text, text, date, date)', 'execute')
     or has_function_privilege('authenticated', 'public.extender_cuota_por_recibo(text, text, text, date, date)', 'execute') then
    raise exception 'extender_cuota_por_recibo no puede ejecutarse desde el navegador';
  end if;
  if has_column_privilege('authenticated', 'public.recibos', 'entrega_pendiente_desde', 'UPDATE')
     or has_column_privilege('authenticated', 'public.recibos', 'entrega_pendiente_desde', 'INSERT') then
    raise exception 'entrega_pendiente_desde solo la escribe el servidor';
  end if;
  if not has_function_privilege('service_role', 'public.extender_cuota_por_recibo(text, text, text, date, date)', 'execute') then
    raise exception 'service_role tiene que poder ejecutar extender_cuota_por_recibo';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'extender_cuota_por_recibo'
       and p.prosecdef and 'search_path=""' = any (p.proconfig)
  ) then
    raise exception 'extender_cuota_por_recibo tiene que ser SECURITY DEFINER con search_path vacío';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_suscripciones_entrega_pendiente'
                  and tgrelid = 'public.suscripciones'::regclass and not tgisinternal) then
    raise exception 'falta el trigger que impide renovar a mano con la entrega pendiente';
  end if;
end;
$$;
