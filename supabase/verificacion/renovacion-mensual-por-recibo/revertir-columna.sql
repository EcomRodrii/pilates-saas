-- OPCIONAL, después de `revertir.sql`: borra la marca de entregas pendientes y su índice.
-- Se niega si queda alguna pendiente: borrarla perdería el único rastro de un cobro sin entregar.
-- Comprobar y borrar con la tabla bloqueada: una marca escrita entre medias no se pierde.
begin;
set local lock_timeout = '5s';
lock table public.recibos in access exclusive mode;

do $$
begin
  if exists (select 1 from public.recibos where entrega_pendiente_desde is not null) then
    raise exception 'HAY_ENTREGAS_PENDIENTES: resuélvelas antes de borrar la columna';
  end if;
end;
$$;

drop index if exists public.recibos_entrega_pendiente_idx;
alter table public.recibos drop column if exists entrega_pendiente_desde;
commit;
