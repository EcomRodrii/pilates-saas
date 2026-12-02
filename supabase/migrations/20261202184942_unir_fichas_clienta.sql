-- Unir la ficha que una clienta se creó sola al entrar en la app con la ficha que el estudio ya tenía de ella.
-- Pasa cuando el estudio importa a sus clientes SIN correo: al entrar con el suyo no hay ficha que casar y nace una vacía.
--
-- Solo servidor (service_role): la ruta comprueba rol y estudio; esta función vuelve a comprobar que ambas fichas son
-- del estudio y que la nueva está vacía de dinero y de plan, para que una unión equivocada no pueda mover cobros.
create or replace function public.unir_fichas_clienta(p_studio text, p_nueva text, p_destino text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n public.socios%rowtype;
  d public.socios%rowtype;
begin
  select * into n from public.socios where id = p_nueva and studio_id = p_studio and borrado_en is null for update;
  select * into d from public.socios where id = p_destino and studio_id = p_studio and borrado_en is null for update;
  if n.id is null or d.id is null or n.id = d.id then
    raise exception 'ficha_no_valida' using errcode = 'P0001';
  end if;
  if n.auth_user_id is null then raise exception 'la_nueva_no_tiene_cuenta' using errcode = 'P0001'; end if;
  if d.auth_user_id is not null or coalesce(d.email, '') <> '' then
    raise exception 'el_destino_ya_tiene_cuenta_o_correo' using errcode = 'P0001';
  end if;
  -- La nueva no puede traer dinero ni plan: eso no se mueve de una ficha a otra por nombre.
  if exists (select 1 from public.suscripciones where socio_id = n.id)
     or exists (select 1 from public.recibos where socio_id = n.id)
     or exists (select 1 from public.plazas_fijas where socio_id = n.id)
     or exists (select 1 from public.recuperaciones where socio_id = n.id)
     or exists (select 1 from public.citas where socio_id = n.id)
     or exists (select 1 from public.ventas_pos where socio_id = n.id)
     or exists (select 1 from public.pagos_clase where socio_id = n.id) then
    raise exception 'la_nueva_tiene_plan_o_cobros' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.reservas r join public.reservas q on q.sesion_id = r.sesion_id and q.socio_id = d.id
             where r.socio_id = n.id and r.estado <> 'CANCELADA' and q.estado <> 'CANCELADA') then
    raise exception 'las_dos_tienen_reserva_en_la_misma_clase' using errcode = 'P0001';
  end if;

  update public.socios set borrado_en = now(), auth_user_id = null, email = null where id = n.id;
  update public.reservas set socio_id = d.id where socio_id = n.id;
  update public.aceptaciones_contrato_eventos set socio_id = d.id where socio_id = n.id;
  update public.consentimientos_marketing_eventos set socio_id = d.id where socio_id = n.id;
  update public.consentimientos_salud_eventos set socio_id = d.id where socio_id = n.id;
  update public.socios set
    auth_user_id = n.auth_user_id, email = n.email,
    telefono = coalesce(nullif(d.telefono, ''), n.telefono),
    aceptacion_fecha = n.aceptacion_fecha, aceptacion_firma = n.aceptacion_firma, aceptacion_origen = n.aceptacion_origen,
    aceptacion_por = n.aceptacion_por, aceptacion_version = n.aceptacion_version,
    consentimiento_marketing_en = n.consentimiento_marketing_en, consentimiento_marketing_por = n.consentimiento_marketing_por,
    consentimiento_marketing_texto = n.consentimiento_marketing_texto
  where id = d.id;
end;
$$;

-- Ojo: `revoke ... from public` no basta (pg_default_acl da EXECUTE directo a anon/authenticated).
revoke all on function public.unir_fichas_clienta(text, text, text) from public;
revoke all on function public.unir_fichas_clienta(text, text, text) from anon;
revoke all on function public.unir_fichas_clienta(text, text, text) from authenticated;
grant execute on function public.unir_fichas_clienta(text, text, text) to service_role;
