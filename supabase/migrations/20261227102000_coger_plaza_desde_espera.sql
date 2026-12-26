-- I-043. La alumna que espera pide la plaza libre. NUNCA sube a otra persona: hace la promoción de siempre (aforo, derecho,
-- horario, impago y ORDEN los decide ella, no una copia) dentro de un bloque que se deshace entero si no sale su reserva.
-- Con `p_simular` se deshace siempre: es lo que dice si se enseña el botón y con qué pagaría.
create or replace function public.coger_plaza_desde_espera(
  p_studio_id text, p_reserva_id text, p_socio_id text, p_simular boolean)
returns table(puede boolean, paga text)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sesion text;
  v_promovida text;
  v_estado text;
  v_puede boolean := false;
  v_paga text;
begin
  select r.sesion_id into v_sesion
    from public.reservas r join public.sesiones s on s.id = r.sesion_id and s.studio_id = r.studio_id
   where r.id = p_reserva_id and r.studio_id = p_studio_id and r.socio_id = p_socio_id
     and r.estado = 'LISTA_ESPERA' and r.oferta_expira_en is null
     and s.inicio > now() and not coalesce(s.cancelada, false);
  if v_sesion is null then
    return query select false, null::text;
    return;
  end if;

  begin
    select x.promovida_socio_id into v_promovida
      from public.promocionar_espera_de_sesion(p_studio_id, v_sesion) x;
    select r.estado into v_estado from public.reservas r where r.id = p_reserva_id;
    -- Otra persona, una oferta con plazo, o nadie: no se toca nada.
    if v_promovida is distinct from p_socio_id or v_estado is distinct from 'CONFIRMADA' then
      raise exception 'DESHACER';
    end if;
    select pt.nombre into v_paga
      from public.reservas r
      join public.suscripciones su on su.id = r.bono_suscripcion_id and su.studio_id = r.studio_id
      join public.planes_tarifa pt on pt.id = su.plan_id and pt.studio_id = su.studio_id
     where r.id = p_reserva_id and pt.tipo <> 'MENSUAL';
    v_puede := true;
    if p_simular then
      raise exception 'DESHACER';
    end if;
  exception when raise_exception then
    -- Las variables sobreviven al deshacer. Un error que no sea el nuestro tampoco deja nada a medias.
    if sqlerrm <> 'DESHACER' then
      raise warning 'coger_plaza_desde_espera (%): %', p_reserva_id, sqlerrm;
      v_puede := false;
      v_paga := null;
    end if;
  end;

  return query select v_puede, v_paga;
end;
$function$;

revoke all on function public.coger_plaza_desde_espera(text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.coger_plaza_desde_espera(text, text, text, boolean) to service_role;
