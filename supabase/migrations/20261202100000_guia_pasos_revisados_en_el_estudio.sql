-- Los pasos de la guía de puesta en marcha que la propietaria ya dio por revisados, en el ESTUDIO.
--
-- Antes vivían solo en el localStorage del navegador: en otro dispositivo la tarjeta «Decide cómo se
-- reserva y se cancela» volvía a «0 de 2» (un estudio lo preguntó el 2-dic-2026). Es una comodidad de
-- quien mira, no un dato de negocio: saltar nunca da un paso por hecho.
--
-- ⚠️ El GRANT va en la misma migración: `authenticated` solo escribe las columnas de `studios` que se
-- nombran (migr 20260910171150). La RLS de `studios` no cambia (misma fila, mismas políticas).
alter table public.studios
  add column if not exists guia_pasos_saltados text[] not null default '{}';

comment on column public.studios.guia_pasos_saltados is
  'Ids de pasos de la guía de puesta en marcha que la propietaria marcó como revisados o saltados. Solo comodidad de pantalla; no da nada por hecho.';

grant update (guia_pasos_saltados) on public.studios to authenticated;
