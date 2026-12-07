-- El estudio decide si sale en «Descubrir», el buscador de la app Tentare.
--
-- Decisión del fundador (7-dic-2026): salen TODOS de serie y cada uno puede quitarse. No es
-- `visible_en_network` (el directorio web de Tentare Network, apagado de serie): son dos
-- escaparates distintos y encender este no toca aquel.
--
-- ⚠️ El GRANT va en la misma migración: `authenticated` solo escribe las columnas de `studios`
-- que se nombran (migr 20260910171150).
alter table public.studios
  add column if not exists visible_en_app boolean not null default true;

comment on column public.studios.visible_en_app is
  'Si true (de serie), el estudio sale en «Descubrir» de la app Tentare. La página pública oculta y las demos no salen nunca.';

grant update (visible_en_app) on public.studios to authenticated;
