-- Cobrar la renovación de un bono EN PAUSA lo reactivaba: `renovar_bono_idempotente` ponía
-- `estado='ACTIVA'` sin mirar la pausa. Las sesiones pagadas se suman igual, pero la pausa decide
-- cuándo vuelve a estar activo: misma regla que ya siguen las cuotas mensuales en
-- `extender_cuota_por_recibo` (20261221150000).
--
-- Solo cambia la expresión de `estado`. Firma, permisos, idempotencia por recibo y contexto del
-- libro son los de 20261002133851. No toca datos: los bonos ya reactivados no se corrigen aquí.
-- Orden: aplicarla ANTES de desplegar el código. Al revés no rompe nada, pero hasta aplicarla cobrar
-- sigue reactivando el bono y revertir esa entrega ya no lo devuelve a la pausa.
-- Reversión: volver a crear la función con la definición de 20261002133851.

create or replace function public.renovar_bono_idempotente(p_recibo_id text, p_studio_id text, p_sesiones integer)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_aplicada boolean; v_suscripcion_id text; v_saldo int;
begin
  if not public.es_llamada_servicio() and p_studio_id is distinct from public.current_studio_id() then
    raise exception 'STUDIO_MISMATCH'; end if;
  if p_sesiones is null or p_sesiones <= 0 then return null; end if;
  select r.entrega_aplicada, r.suscripcion_id into v_aplicada, v_suscripcion_id
    from recibos as r where r.id = p_recibo_id and r.studio_id = p_studio_id for update;
  if not found then return null; end if;
  if v_aplicada is true then return null; end if;
  if v_suscripcion_id is null then return null; end if;

  perform set_config('tentare.ledger',
    jsonb_build_object('tipo', 'RENOVACION', 'recibo_id', p_recibo_id)::text, true);

  -- `s.estado` se lee dentro del UPDATE: una pausa que entra a la vez tampoco se deshace.
  update suscripciones s set sesiones_restantes = coalesce(s.sesiones_restantes,0) + p_sesiones,
         estado = case when s.estado = 'PAUSADA' then 'PAUSADA' else 'ACTIVA' end
   where s.id = v_suscripcion_id and s.studio_id = p_studio_id
  returning s.sesiones_restantes into v_saldo;

  perform set_config('tentare.ledger', '', true);

  if v_saldo is null then return null; end if;
  update recibos set entrega_aplicada = true, entrega_aplicada_en = now()
   where id = p_recibo_id and studio_id = p_studio_id;
  return v_saldo;
end; $function$;

revoke all on function public.renovar_bono_idempotente(text, text, integer) from public, anon, authenticated;
grant execute on function public.renovar_bono_idempotente(text, text, integer) to service_role;

-- Verificación: el estado FINAL, no lo que se escribió.
do $$
declare
  f regprocedure := 'public.renovar_bono_idempotente(text, text, integer)'::regprocedure;
begin
  if position('when s.estado = ''PAUSADA'' then ''PAUSADA''' in pg_get_functiondef(f)) = 0 then
    raise exception 'renovar_bono_idempotente sigue sin respetar la pausa';
  end if;
  if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
    raise exception 'renovar_bono_idempotente no puede ejecutarse desde el navegador';
  end if;
  if not has_function_privilege('service_role', f, 'execute') then
    raise exception 'service_role tiene que poder ejecutar renovar_bono_idempotente';
  end if;
end;
$$;
