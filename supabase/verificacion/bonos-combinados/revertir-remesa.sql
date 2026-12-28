-- Deshace 20261228130000_remesa_bono_pago_unico. No toca ningún dato. En una transacción:
--   psql -1 -v ON_ERROR_STOP=1 -f revertir-remesa.sql
-- ⚠️ ORDEN: antes de `revertir.sql`, que se para si esto sigue puesto. Después de esto, lo único que deja fuera del fichero SEPA a
-- estos recibos es el filtro de la pantalla.
set lock_timeout = '5s';

drop trigger trg_recibos_pago_unico_al_crear on public.recibos;
drop trigger trg_recibos_pago_unico_al_banco on public.recibos;
drop function public.recibos_pago_unico_trg();
drop function public.suscripcion_de_pago_unico(text, text);
