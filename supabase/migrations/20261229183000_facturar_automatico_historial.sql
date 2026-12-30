-- Historial de «Facturar automáticamente», por estudio.
--
-- El ajuste no es retroactivo, pero la vigilancia de cobros sin factura solo
-- podía leer su valor de HOY: al encenderlo, los cobros hechos con él apagado
-- pasaban a contarse como avería del producto.
--
-- `facturar_automatico_historial_desde` es desde cuándo se anotan los cambios de
-- ESE estudio (ahora, para los que ya existen; su alta, para los nuevos). No es
-- una fecha de activación ni se reconstruye nada hacia atrás: de un cobro
-- anterior no se puede saber cómo estaba el ajuste.
--
-- El historial lo escribe la base, escriba quien escriba el ajuste. Las columnas
-- nuevas no tienen GRANT de escritura para el navegador.
alter table public.studios
  add column if not exists facturar_automatico_historial_desde timestamptz not null default now(),
  add column if not exists facturar_automatico_historial jsonb not null default '[]'::jsonb;

comment on column public.studios.facturar_automatico_historial_desde is
  'Desde cuándo se anotan los cambios de facturar_automatico. Antes de esto el valor es desconocido.';
comment on column public.studios.facturar_automatico_historial is
  'Cambios de facturar_automatico desde esa fecha, en orden: [{"activo": bool, "en": timestamptz}].';

create or replace function public.anotar_facturar_automatico()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.facturar_automatico is distinct from old.facturar_automatico then
    new.facturar_automatico_historial := old.facturar_automatico_historial
      || jsonb_build_array(jsonb_build_object('activo', new.facturar_automatico, 'en', clock_timestamp()));
  end if;
  return new;
end;
$$;

revoke execute on function public.anotar_facturar_automatico() from public, anon, authenticated;

drop trigger if exists studios_anotar_facturar_automatico on public.studios;
create trigger studios_anotar_facturar_automatico
  before update of facturar_automatico on public.studios
  for each row execute function public.anotar_facturar_automatico();
