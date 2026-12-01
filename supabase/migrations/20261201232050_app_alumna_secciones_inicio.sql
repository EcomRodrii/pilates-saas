-- La propietaria elige dos secciones del Inicio de la app de sus clientes.
--
-- «Tu progreso esta semana» y la tarjeta «¿Qué tal la clase?» iban fijas: ningún ajuste las
-- quitaba (un estudio lo pidió el 1-dic-2026). De serie las dos SALEN, como hasta ahora.
--
-- ⚠️ `app_pide_valoracion` solo toca lo que se ve DENTRO de la app (la tarjeta de Inicio, la de
-- la ficha de la reserva y la pregunta del servidor `?pendiente=1`). El correo que invita a
-- valorar tiene su propio ajuste (`pedir_valoracion_por_email`, migr 20261128140100) y los avisos
-- del móvil, el suyo (`avisos_push_apagados`).
--
-- ⚠️ El GRANT va en la misma migración: `authenticated` solo escribe las columnas de `studios`
-- que se nombran (migr 20260910171150) y una columna nueva NO entra sola; sin él, Configuración
-- diría «guardado» sin escribir nada.
alter table public.studios
  add column if not exists app_muestra_progreso boolean not null default true,
  add column if not exists app_pide_valoracion boolean not null default true;

comment on column public.studios.app_muestra_progreso is
  'Si true, el Inicio de la app de la clienta enseña «Tu progreso esta semana». Apagado, no sale.';
comment on column public.studios.app_pide_valoracion is
  'Si true, la app pide valorar la última clase (tarjeta de Inicio y de la reserva). Apagado, no se pide dentro de la app; el correo y el aviso del móvil tienen sus propios ajustes.';

grant update (app_muestra_progreso, app_pide_valoracion) on public.studios to authenticated;
