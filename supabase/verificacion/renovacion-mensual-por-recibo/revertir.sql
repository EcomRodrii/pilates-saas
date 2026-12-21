-- REVERSIÓN de 20261221150000_renovacion_mensual_por_recibo (NO es una migración del repo).
-- Ensayada en base desechable por supabase/tests/renovacion-mensual-por-recibo-reversion.test.ts.
--
-- Orden obligatorio: PRIMERO revertir el código. El código nuevo extiende las cuotas mensuales
-- con `extender_cuota_por_recibo`: sin la función, cada renovación mensual cobrada quedaría
-- pendiente y, sin la columna, ni siquiera marcada.
--
-- Antes de ejecutarlo, listar las entregas pendientes: el código antiguo no las recoge.
--   select id, studio_id, estado, entrega_pendiente_desde from public.recibos
--    where entrega_pendiente_desde is not null order by entrega_pendiente_desde;
-- Cada una es un cobro sin periodo entregado: se resuelve a mano antes de seguir.
--
-- Quita la función y el trigger que impide renovar a mano con la entrega pendiente. La columna y su índice se CONSERVAN (el código antiguo no los lee y
-- guardan la traza); `revertir-columna.sql` los borra si de verdad hace falta.
drop trigger if exists trg_suscripciones_entrega_pendiente on public.suscripciones;
drop function if exists public.suscripciones_entrega_pendiente_trg();
drop function if exists public.extender_cuota_por_recibo(text, text, text, date, date);

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('extender_cuota_por_recibo', 'suscripciones_entrega_pendiente_trg')) then
    raise exception 'la función sigue existiendo';
  end if;
end;
$$;
