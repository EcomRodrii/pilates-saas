-- ⚠️ ESCRIBE, Y ABRE VENTAS DE VERDAD. PASO 2 de 2, después de 20261231020000_bonos_combinados_editor_en_todos. En una transacción:
--   psql -1 -v ON_ERROR_STOP=1 -f abrir-venta-en-todos.sql
-- No es una migración a propósito: así nadie la aplica por estar pendiente. Necesita su propio sí, y antes un pago completo con Stripe en
-- modo prueba. Al aplicarla, pasarla a supabase/migrations con ese mismo texto.
--
-- Abre la venta en los estudios que siguen los cambios de todos y, de serie, en los nuevos. No toca los que van aparte.
-- No publica nada: con la venta cerrada, el formulario deja los bonos combinados en borrador, y cada dueña pone el suyo a la venta cuando
-- quiere. La línea 8 de estado-encendido.sql dice antes si hay alguno ya publicado, que se vendería desde este momento.
-- Sale cuántos estudios se han abierto. ⚠️ Repetirla abre también el que se cerrara solo: para dejar uno cerrado del todo, apartarlo:
--   update public.studios set bonos_combinados_venta_abierta = false, bonos_combinados_en_todos = false where id = '…';
-- PARAR: cerrar-venta-en-todos.sql
set lock_timeout = '5s';
alter table public.studios alter column bonos_combinados_venta_abierta set default true;
comment on column public.studios.bonos_combinados_venta_abierta is 'Se pueden vender bonos combinados. Abierta de serie. Cerrarla no toca tarifas ni compras.';
with c as (
  update public.studios as s set bonos_combinados_venta_abierta = true
   where s.bonos_combinados_en_todos and s.bonos_combinados_activo and not s.bonos_combinados_venta_abierta
     and s.bonos_combinados_tarifa_cerrada is not null and s.bonos_combinados_cobro_abierto is not null
  returning 1)
select count(*) as abiertos from c;
