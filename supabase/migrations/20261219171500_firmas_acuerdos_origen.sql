-- TENTARE — firma de acuerdos en recepción (fase 3b, 19-dic-2026).
--
-- Hasta ahora toda firma la hacía la propia clienta desde su app o al reservar. En recepción, con la clienta
-- delante y el dispositivo del estudio, la firma la REGISTRA una persona del equipo: es otra prueba (no es
-- lo mismo «firmó desde su móvil» que «firmó en la tablet del estudio, anotada por X»), así que queda dicho.
--
--  · origen: 'app' (como siempre, por defecto: las firmas existentes quedan como 'app') o 'recepcion'.
--  · registrada_por: la cuenta del equipo que registró la firma en recepción (null si la hizo la clienta).
--
-- ADITIVA: dos columnas con valor por defecto, sin tocar datos ni políticas. `registrada_por` es dato de la
-- persona del equipo: no sale en la exportación de la clienta.

set lock_timeout = '5s';

alter table public.firmas_acuerdos
  add column if not exists origen text not null default 'app';
alter table public.firmas_acuerdos
  add column if not exists registrada_por uuid;

alter table public.firmas_acuerdos drop constraint if exists firmas_acuerdos_origen_chk;
alter table public.firmas_acuerdos
  add constraint firmas_acuerdos_origen_chk check (
    (origen = 'app' and registrada_por is null) or (origen = 'recepcion' and registrada_por is not null)
  ) not valid;
alter table public.firmas_acuerdos validate constraint firmas_acuerdos_origen_chk;
