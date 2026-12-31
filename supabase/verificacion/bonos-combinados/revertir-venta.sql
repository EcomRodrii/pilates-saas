-- Deshace 20261228131000_venta_bonos_combinados_cerrada. En una transacción:
--   psql -1 -v ON_ERROR_STOP=1 -f revertir-venta.sql
-- ⚠️ ORDEN: 1) las dos rutas de pago dejan de preguntar a `estado_venta_tarifa` (sin ella darían error) y los catálogos dejan de leer
-- `studios.bonos_combinados_venta_abierta` (busca los que usan `lib/planes/venta-cerrada.ts`: sin la columna, la Caja no carga y en la
-- hoja de una clase tampoco se podrían pagar las tarifas normales); 2) esto; 3) `revertir.sql`.
-- Quita los parches de las definiciones VIVAS, así que no pisa lo que haya cambiado después.
--
-- Sin la guardia, una tarifa publicada se vende otra vez. Por eso se para, sin tocar nada, si alguna tiene ahora la venta cerrada: antes
-- alguien tiene que decidir qué se hace con ella. Las decisiones guardadas en las columnas se pierden: anotarlas.
set lock_timeout = '5s';
-- Primero `studios`: borrar un estudio bloquea en ese orden, y al revés se esperarían el uno al otro.
lock table public.studios, public.planes_tarifa in share row exclusive mode;

do $guarda$
declare
  v_n int;
begin
  select count(*) into v_n from public.planes_tarifa as p join public.studios as s on s.id = p.studio_id
   where p.tipo = 'BONO' and p.reparto_sesiones is not null and (p.activo is not false or p.venta_interna is true)
     and not s.bonos_combinados_venta_abierta;
  if v_n > 0 then
    raise exception 'VENTA_CERRADA: % tarifas combinadas publicadas volverían a venderse. Decide antes qué se hace con ellas.', v_n;
  end if;
end
$guarda$;

do $patch$
declare
  c record;
  v_def text;
begin
  for c in select * from (values
    ('registrar_venta_pos',
     $a$IF v_activo IS FALSE OR public.estado_venta_tarifa(p_studio_id, v_ref) IS DISTINCT FROM 'ABIERTA' THEN RAISE EXCEPTION 'PLAN_INACTIVO:%', v_nombre; END IF;$a$,
     $b$IF v_activo IS FALSE THEN RAISE EXCEPTION 'PLAN_INACTIVO:%', v_nombre; END IF;$b$),
    ('asignar_plan_completo',
     $a$(v_plan.activo is not true and not (v_plan.venta_interna and v_plan.archivado_en is null)) or public.estado_venta_tarifa(p_studio_id, v_plan.id) is distinct from 'ABIERTA'$a$,
     $b$(v_plan.activo is not true and not (v_plan.venta_interna and v_plan.archivado_en is null))$b$),
    ('reactivar_suscripcion',
     $a$if v_ciclo_nuevo and public.estado_venta_tarifa(p_studio_id, v_plan.id) is distinct from 'ABIERTA' then
    raise exception 'PLAN_NO_VALIDO' using errcode = 'P0001';
  end if;
  if v_ciclo_nuevo then$a$,
     $b$if v_ciclo_nuevo then$b$)) as t(fn, antes, ahora)
  loop
    select pg_get_functiondef(p.oid) into strict v_def from pg_proc as p where p.pronamespace = 'public'::regnamespace and p.proname = c.fn;
    if length(v_def) - length(replace(v_def, c.antes, '')) <> length(c.antes) then
      raise exception 'venta de bonos combinados: % no tiene el parche esperado una sola vez', c.fn;
    end if;
    execute replace(v_def, c.antes, c.ahora);
  end loop;
end
$patch$;

drop function public.estado_venta_tarifa(text, text);
drop trigger trg_studios_venta_bonos_combinados on public.studios;
drop function public.studios_venta_bonos_combinados_trg();
-- El freno de 20261231130000 lee una de estas columnas: sin quitarlo, ninguna tarifa se podría volver a editar. Al volver a
-- poner la venta, aplicar también esa migración.
drop trigger if exists trg_planes_tarifa_no_retirar_al_combinar on public.planes_tarifa;
drop function if exists public.planes_tarifa_no_retirar_al_combinar();
alter table public.studios
  drop constraint studios_venta_bonos_combinados_decidida,
  drop column bonos_combinados_venta_abierta,
  drop column bonos_combinados_tarifa_cerrada,
  drop column bonos_combinados_cobro_abierto;
