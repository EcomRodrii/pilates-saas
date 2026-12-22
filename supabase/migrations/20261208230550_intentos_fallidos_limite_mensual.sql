-- El rechazo por el máximo mensual de la cuota (20261204231502) también se apunta como intento fallido de reserva
-- («quiere más clases de las que su cuota le da» es una señal de venta, igual que el semanal). El insert del
-- servidor va sin `await` a propósito, así que un motivo que el CHECK no conoce se perdería EN SILENCIO.
--
-- Mismos motivos que la restricción viva (medida el 3-dic-2026 con pg_get_constraintdef) más LIMITE_MENSUAL.
alter table public.intentos_reserva_fallidos
  drop constraint if exists intentos_reserva_fallidos_motivo_check;
alter table public.intentos_reserva_fallidos
  add constraint intentos_reserva_fallidos_motivo_check
  check (motivo in (
    'AFORO_LLENO_SIN_ESPERA', 'SIN_PLAN', 'PLAN_NO_INCLUYE_TIPO',
    'FUERA_VENTANA_MINIMA', 'FUERA_VENTANA_MAXIMA',
    'LIMITE_SEMANAL', 'MAX_SIMULTANEAS',
    'CONFLICTO_HORARIO', 'NECESITA_AUTORIZACION',
    'RESERVA_BLOQUEADA_IMPAGO', 'LIMITE_SEMANAL_ACTIVIDAD', 'SIN_ENTITLEMENT',
    'MAX_POR_DIA', 'LIMITE_MENSUAL'
  ));

do $verificacion$
begin
  if position('LIMITE_MENSUAL' in pg_get_constraintdef(
       (select oid from pg_constraint
         where conrelid = 'public.intentos_reserva_fallidos'::regclass
           and conname = 'intentos_reserva_fallidos_motivo_check'))) = 0 then
    raise exception 'intentos_reserva_fallidos_motivo_check no admite LIMITE_MENSUAL';
  end if;
end
$verificacion$;
