-- ESCRIBE. Deja de vender bonos combinados en TODOS los estudios, también en los que van aparte, y en los nuevos. En una transacción:
--   psql -1 -v ON_ERROR_STOP=1 -f cerrar-venta-en-todos.sql
-- Desde ese momento no se compran ni se asignan, y desaparecen de las listas. Las dueñas pueden seguir preparándolos.
-- No toca tarifas, compras, saldos ni reservas: quien tiene uno lo sigue usando, y lo que ya se estaba pagando se entrega.
-- ⚠️ Las tarifas ya publicadas siguen publicadas: el estudio que no venda otra cosa seguirá exigiendo un plan que nadie puede comprar.
-- Para que sus clientas puedan reservar sin él, quitarle ahí «Disponible para vender» en Productos.
-- Sale cuántos se han cerrado. Se puede repetir.
-- Volver a abrir: abrir-venta-en-todos.sql. ⚠️ No abre los que van aparte: si alguno vendía, apuntar antes cuál es y abrirlo a mano.
-- Para uno solo, sin que se vuelva a abrir con los demás:
--   update public.studios set bonos_combinados_venta_abierta = false, bonos_combinados_en_todos = false where id = '…';
set lock_timeout = '5s';
alter table public.studios alter column bonos_combinados_venta_abierta set default false;
comment on column public.studios.bonos_combinados_venta_abierta is 'Se pueden vender bonos combinados. Cerrarla no toca tarifas ni compras.';
with c as (
  update public.studios as s set bonos_combinados_venta_abierta = false
   where s.bonos_combinados_venta_abierta
  returning 1)
select count(*) as cerrados from c;
