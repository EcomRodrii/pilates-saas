-- «El estudio tiene bonos combinados» (`bonos_combinados_activo`) y «se pueden vender» pasan a ser dos cosas, y la segunda nace CERRADA.
-- Cerrada no hay compras, altas ni ciclos NUEVOS. No toca ninguna tarifa (precio, publicación, archivado), compra, saldo ni entrega:
-- lo ya pagado se entrega siempre. Para dejar de vender se cierra la venta. No hace falta archivar nada.
--
-- ⚠️ NO BASTA SOLA. Caja, el alta desde el panel y el ciclo nuevo quedan cerrados aquí. Las dos rutas de pago online
-- (`checkout-embebido` y `stripe/checkout`) tienen que preguntar a `estado_venta_tarifa` antes de abrir un pago: hasta entonces, venden.
-- Marcha atrás: supabase/verificacion/bonos-combinados/revertir-venta.sql
set lock_timeout = '5s';

-- «La función existe» (`bonos_combinados_activo`) y «se puede vender» son dos cosas. De serie, cerrada.
-- Las otras dos son decisiones comerciales SIN TOMAR: null = sin decidir, y sin las dos no se puede abrir la venta.
alter table public.studios
  add column bonos_combinados_venta_abierta boolean not null default false,
  add column bonos_combinados_tarifa_cerrada text check (bonos_combinados_tarifa_cerrada in ('VISIBLES', 'OCULTAS')),
  add column bonos_combinados_cobro_abierto text check (bonos_combinados_cobro_abierto in ('RESPETAR', 'CANCELAR'));
alter table public.studios add constraint studios_venta_bonos_combinados_decidida check (
  not bonos_combinados_venta_abierta
  or (bonos_combinados_activo and bonos_combinados_tarifa_cerrada is not null and bonos_combinados_cobro_abierto is not null));
comment on column public.studios.bonos_combinados_venta_abierta is 'Se pueden vender bonos combinados. Cerrarla no toca tarifas ni compras.';
comment on column public.studios.bonos_combinados_tarifa_cerrada is
  'Con la venta cerrada, ¿las tarifas se siguen viendo? VISIBLES u OCULTAS. NULL = sin decidir. Lo aplica la app en sus listas, la base solo lo dice.';
comment on column public.studios.bonos_combinados_cobro_abierto is
  'Al cerrar, ¿qué pasa con un cobro abierto y SIN pagar? RESPETAR o CANCELAR. NULL = sin decidir. Hoy no lo lee nadie. Lo pagado se entrega siempre.';
grant select (bonos_combinados_venta_abierta, bonos_combinados_tarifa_cerrada, bonos_combinados_cobro_abierto) on public.studios to authenticated;

-- Apagar la función cierra la venta. Encenderla NO la abre: se abre aparte, a mano.
create function public.studios_venta_bonos_combinados_trg() returns trigger
language plpgsql set search_path to '' as $$
begin
  new.bonos_combinados_venta_abierta := false;
  return new;
end;
$$;
revoke all on function public.studios_venta_bonos_combinados_trg() from public, anon, authenticated;
create trigger trg_studios_venta_bonos_combinados before update of bonos_combinados_activo on public.studios
  for each row when (not new.bonos_combinados_activo) execute function public.studios_venta_bonos_combinados_trg();

-- La única regla. Una tarifa que no es combinada siempre da ABIERTA: `activo` y `venta_interna` se siguen mirando donde hoy.
-- Quien pregunta deja pasar SOLO 'ABIERTA': null (la tarifa no es de ese estudio) y lo que se añada mañana son que no.
create function public.estado_venta_tarifa(p_studio_id text, p_plan_id text) returns text
language sql stable security definer set search_path to '' as $$
  select case
           when p.tipo is distinct from 'BONO' or p.reparto_sesiones is null then 'ABIERTA'
           when s.bonos_combinados_venta_abierta then 'ABIERTA'
           when s.bonos_combinados_tarifa_cerrada = 'VISIBLES' then 'CERRADA_VISIBLE'
           when s.bonos_combinados_tarifa_cerrada = 'OCULTAS' then 'CERRADA_OCULTA'
           else 'CERRADA_SIN_DECIDIR'
         end
    from public.planes_tarifa as p join public.studios as s on s.id = p.studio_id
   where p.id = p_plan_id and p.studio_id = p_studio_id;
$$;
revoke all on function public.estado_venta_tarifa(text, text) from public, anon, authenticated;
grant execute on function public.estado_venta_tarifa(text, text) to service_role;

-- Caja, alta desde el panel y ciclo nuevo al reactivar (también el de cortesía). Se parchea la definición viva, como en 20261226120000.
-- La entrega de un pago no pasa por ninguna de las tres.
do $patch$
declare
  c record;
  v_def text;
begin
  for c in select * from (values
    ('registrar_venta_pos',
     $a$IF v_activo IS FALSE THEN RAISE EXCEPTION 'PLAN_INACTIVO:%', v_nombre; END IF;$a$,
     $b$IF v_activo IS FALSE OR public.estado_venta_tarifa(p_studio_id, v_ref) IS DISTINCT FROM 'ABIERTA' THEN RAISE EXCEPTION 'PLAN_INACTIVO:%', v_nombre; END IF;$b$),
    ('asignar_plan_completo',
     $a$(v_plan.activo is not true and not (v_plan.venta_interna and v_plan.archivado_en is null))$a$,
     $b$(v_plan.activo is not true and not (v_plan.venta_interna and v_plan.archivado_en is null)) or public.estado_venta_tarifa(p_studio_id, v_plan.id) is distinct from 'ABIERTA'$b$),
    ('reactivar_suscripcion',
     $a$if v_ciclo_nuevo then$a$,
     $b$if v_ciclo_nuevo and public.estado_venta_tarifa(p_studio_id, v_plan.id) is distinct from 'ABIERTA' then
    raise exception 'PLAN_NO_VALIDO' using errcode = 'P0001';
  end if;
  if v_ciclo_nuevo then$b$)) as t(fn, antes, ahora)
  loop
    -- `strict`: falla si no existe o si hay dos con el mismo nombre.
    select pg_get_functiondef(p.oid) into strict v_def from pg_proc as p where p.pronamespace = 'public'::regnamespace and p.proname = c.fn;
    if length(v_def) - length(replace(v_def, c.antes, '')) <> length(c.antes) then
      raise exception 'venta de bonos combinados: % no tiene la condición esperada una sola vez', c.fn;
    end if;
    execute replace(v_def, c.antes, c.ahora);
  end loop;
end
$patch$;

-- Uso, cuando esté decidido (solo servidor):
--   decidir y abrir  update public.studios set bonos_combinados_tarifa_cerrada = '…', bonos_combinados_cobro_abierto = '…',
--                    bonos_combinados_venta_abierta = true where id = '…';
--   dejar de vender  update public.studios set bonos_combinados_venta_abierta = false where id = '…';
--   apagar todo      update public.studios set bonos_combinados_activo = false where id = '…';
