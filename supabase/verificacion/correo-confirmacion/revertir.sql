-- Rollback de 20261223200000_cola_correo_confirmacion. El código aguanta sin la tabla: las reservas siguen igual y
-- el correo de confirmación deja de salir. Antes de borrar, guardar las FALLIDAS si hay que revisarlas.
select cron.unschedule('correo-confirmacion-reserva')
 where exists (select 1 from cron.job where jobname = 'correo-confirmacion-reserva');
drop table if exists public.correo_confirmacion_reserva;
