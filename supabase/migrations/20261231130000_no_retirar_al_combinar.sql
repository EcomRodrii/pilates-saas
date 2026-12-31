-- Convertir en bono combinado algo que hoy se vende, con la venta cerrada, lo retira sin que nadie lo pida. El formulario ya
-- no lo guarda (`retiraDeLaVenta`, lib/planes/venta-cerrada.ts); esto lo cierra para una escritura directa por la API, para
-- `guardar_tarifa` y para una pestaña abierta con el código anterior.
--
-- Solo para sesiones de usuario: ninguna ruta del servidor convierte tarifas, y el mantenimiento con la clave de servicio
-- sigue pudiendo hacerlo. No escribe en ninguna fila ni toca lo ya comprado: solo rechaza el cambio.
--
-- Vuelta atrás: `drop trigger trg_planes_tarifa_no_retirar_al_combinar on public.planes_tarifa;` y
-- `drop function public.planes_tarifa_no_retirar_al_combinar();`.
set lock_timeout = '5s';

create or replace function public.planes_tarifa_no_retirar_al_combinar()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon')
     and new.tipo = 'BONO' and new.reparto_sesiones is not null
     and not (old.tipo = 'BONO' and old.reparto_sesiones is not null)
     and (old.activo is not false or old.venta_interna)
     and not coalesce((select st.bonos_combinados_venta_abierta from public.studios as st where st.id = new.studio_id), false) then
    raise exception 'CONVERSION_RETIRA_DE_LA_VENTA';
  end if;
  return new;
end;
$$;

revoke all on function public.planes_tarifa_no_retirar_al_combinar() from public, anon, authenticated;

drop trigger if exists trg_planes_tarifa_no_retirar_al_combinar on public.planes_tarifa;
create trigger trg_planes_tarifa_no_retirar_al_combinar
  before update of tipo, reparto_sesiones on public.planes_tarifa
  for each row execute function public.planes_tarifa_no_retirar_al_combinar();
