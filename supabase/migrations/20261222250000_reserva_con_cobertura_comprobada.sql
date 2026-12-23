-- Manager móvil («Añadir persona») apunta sin vender ni cobrar: la plaza solo se confirma si queda COMPROBADO
-- quién la paga (un crédito descontado, una recuperación usada o una cuota vigente que cubre la clase).
--
-- Envuelve `reservar_plaza`, sin modificarla: si el comprobante no está, se lanza SIN_ENTITLEMENT y la
-- transacción entera se deshace (ni reserva ni descuento). No toma candados propios.
--
-- Para deshacerla: drop function public.reservar_plaza_con_cobertura(text, text, text, text);
-- (con ella quitada, el móvil deja de apuntar; el resto de reservas no la usa).

create or replace function public.reservar_plaza_con_cobertura(
  p_studio_id text, p_sesion_id text, p_socio_id text, p_reserva_id text
)
returns table(estado text, posicion_espera integer, bono_resultado text, bono_saldo_restante integer, bono_suscripcion_id text)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
#variable_conflict use_column
declare
  r record;
  v_tipo text;
begin
  select * into r from public.reservar_plaza(
    p_studio_id => p_studio_id, p_sesion_id => p_sesion_id, p_socio_id => p_socio_id, p_reserva_id => p_reserva_id,
    p_saltar_gate_impago => true, p_exigir_entitlement => true,
    -- La elige `reservar_plaza` bajo su candado; el valor solo le dice que hay que gastar el que toque.
    p_suscripcion_id => 'elegir-en-la-rpc');

  if r.estado = 'CONFIRMADA' and r.bono_resultado is distinct from 'CONSUMIDA' then
    select s.tipo_clase_id into v_tipo from public.sesiones s where s.id = p_sesion_id and s.studio_id = p_studio_id;
    if not exists (
         select 1 from public.recuperaciones rc
          where rc.studio_id = p_studio_id and rc.usada_en_reserva_id = p_reserva_id and rc.estado = 'USADA')
    then
      -- `for share`: si la cuota se está cancelando en este momento, se espera y se mira cómo quedó.
      perform 1
         from public.suscripciones s
         join public.planes_tarifa p on p.id = s.plan_id and p.studio_id = s.studio_id
        where v_tipo is not null
          and s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
          and p.tipo = 'MENSUAL'
          and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
          and public.plan_cubre_tipo_clase(p.id, v_tipo)
        order by s.id collate "C"
          for share of s;
      if not found then
        raise exception 'SIN_ENTITLEMENT';
      end if;
    end if;
  end if;

  return query select r.estado, r.posicion_espera, r.bono_resultado, r.bono_saldo_restante, r.bono_suscripcion_id;
end;
$$;

revoke all on function public.reservar_plaza_con_cobertura(text, text, text, text) from public, anon, authenticated;
grant execute on function public.reservar_plaza_con_cobertura(text, text, text, text) to service_role;
