-- En la migración 20261231120000 van la función y los disparadores de `socios` (sin lo de webhook_events).
-- PROPUESTA SIN APLICAR. Va DESPUÉS de cola-tareas.sql. La supresión de una ficha
-- alcanza a la cola en la misma transacción, venga de donde venga (eliminar,
-- purga del estudio o a mano). No depende de la aplicación ni del interruptor.
create function public.cola_al_suprimir_socia() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.cola_olvidar_socias(old.studio_id, array[old.id]);
  -- Sus constancias de envío (`valoracion:<sesión>:<clienta>`), en la misma transacción.
  delete from public.webhook_events where id like 'valoracion:%' and split_part(id, ':', 3) = old.id;
  return null;
end $$;
revoke all on function public.cola_al_suprimir_socia() from public, anon, authenticated;

create trigger cola_olvidar_al_suprimir after update of borrado_en on public.socios
  for each row when (old.borrado_en is null and new.borrado_en is not null)
  execute function public.cola_al_suprimir_socia();
create trigger cola_olvidar_al_borrar after delete on public.socios
  for each row execute function public.cola_al_suprimir_socia();

-- Y que no reaparezcan: quien ya había leído la ficha puede intentar crear la
-- constancia después de la supresión y morir antes de purgarla. `for share` espera a
-- una supresión a medias y vuelve a mirar; si no queda ficha viva, no se crea nada.
-- Solo actúa sobre estas claves: los eventos de Stripe no pasan por aquí.
create function public.cola_no_recrear_constancia() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.socios where id = split_part(new.id, ':', 3) and borrado_en is null for share;
  if not found then return null; end if;
  return new;
end $$;
revoke all on function public.cola_no_recrear_constancia() from public, anon, authenticated;

create trigger cola_constancia_solo_de_vivas before insert on public.webhook_events
  for each row when (new.id like 'valoracion:%') execute function public.cola_no_recrear_constancia();
