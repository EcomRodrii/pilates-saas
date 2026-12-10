-- Reportar a una persona desde «Amigas»: un ámbito más de las denuncias que ya
-- existen (App Store 1.2). Lo revisa el estudio; si decide actuar, esa ficha deja
-- de poder usar Amigas. No se borra ningún dato.

alter table public.socios add column if not exists amigas_suspendidas_en timestamptz;
comment on column public.socios.amigas_suspendidas_en is
  'Con fecha, esta ficha no usa «Amigas» ni sale en la de nadie: lo decidió quien revisó una denuncia.';

alter table public.denuncias
  add column if not exists socia_denunciada_id text references public.socios(id) on delete cascade;
comment on column public.denuncias.socia_denunciada_id is
  'Solo en el ámbito AMIGAS: la ficha reportada.';

-- Las restricciones que daban por hecho que todo era un chat o el tablón.
alter table public.denuncias drop constraint if exists denuncias_ambito_check;
alter table public.denuncias add constraint denuncias_ambito_check
  check (ambito in ('CHAT_INSTRUCTORA', 'CHAT_ESTUDIO', 'TABLON', 'AMIGAS'));
alter table public.denuncias drop constraint if exists denuncias_chat_con_conversacion;
alter table public.denuncias add constraint denuncias_chat_con_conversacion
  check ((ambito in ('CHAT_INSTRUCTORA', 'CHAT_ESTUDIO')) = (conversacion_id is not null));
alter table public.denuncias drop constraint if exists denuncias_sobre_algo;
alter table public.denuncias add constraint denuncias_sobre_algo
  check (motivo = 'BLOQUEO' or mensaje_id is not null or comentario_id is not null or socia_denunciada_id is not null);
alter table public.denuncias drop constraint if exists denuncias_amigas_con_persona;
alter table public.denuncias add constraint denuncias_amigas_con_persona
  check ((ambito = 'AMIGAS') = (socia_denunciada_id is not null));

-- La misma persona no reporta dos veces a la misma mientras siga pendiente.
create unique index if not exists uq_denuncias_amigas_pendiente
  on public.denuncias (denunciante_auth_user_id, socia_denunciada_id)
  where estado = 'PENDIENTE' and socia_denunciada_id is not null;
create index if not exists idx_denuncias_socia_denunciada
  on public.denuncias (socia_denunciada_id) where socia_denunciada_id is not null;

create or replace function public.resolver_denuncia(
  p_denuncia_id text, p_studio_id text, p_accion text, p_revisor text, p_por uuid
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_d public.denuncias%rowtype;
  v_tipo text;
  v_resultado text;
  v_cerradas jsonb;
begin
  if p_accion is null or p_accion not in ('MANTENER', 'OCULTAR', 'CERRAR_CONVERSACION')
     or p_revisor is null or p_revisor not in ('ESTUDIO', 'TENTARE') then
    raise exception 'ACCION_INVALIDA' using errcode = '22023';
  end if;

  -- Solo la puede resolver quien le toca (el estudio las suyas; Tentare las suyas y las
  -- del estudio sin revisar en 24 h) y nunca quien escribió lo denunciado.
  select d.* into v_d
    from public.denuncias d
   where d.id = p_denuncia_id
     and d.studio_id = p_studio_id
     and (d.destino = p_revisor or (p_revisor = 'TENTARE' and d.creada_en < now() - interval '24 hours'))
     and d.autor_auth_user_id is distinct from p_por
   for update;
  if v_d.id is null then
    raise exception 'DENUNCIA_NO_EXISTE' using errcode = 'P0002';
  end if;
  if v_d.estado <> 'PENDIENTE' then
    raise exception 'DENUNCIA_YA_RESUELTA' using errcode = 'P0001';
  end if;
  if p_accion = 'OCULTAR' and v_d.mensaje_id is null and v_d.comentario_id is null and v_d.socia_denunciada_id is null then
    raise exception 'ACCION_INVALIDA' using errcode = '22023';
  end if;
  if p_accion = 'CERRAR_CONVERSACION' then
    select c.tipo into v_tipo
      from public.conversaciones c
     where c.id = v_d.conversacion_id and c.studio_id = p_studio_id;
    if v_tipo is distinct from 'ALUMNA_INSTRUCTORA' then
      raise exception 'ACCION_INVALIDA' using errcode = '22023';
    end if;
  end if;

  v_resultado := case p_accion
    when 'MANTENER' then 'MANTENIDA'
    when 'OCULTAR' then 'CONTENIDO_OCULTO'
    else 'CONVERSACION_CERRADA'
  end;

  -- Esta y las demás pendientes del mismo contenido (o del mismo hilo, si se cierra):
  -- una decisión, una vez. Las mismas reglas de quién puede que arriba.
  with cerradas as (
    update public.denuncias d
       set estado = v_resultado, resuelta_en = now(), resuelta_por = p_por, revisada_por = p_revisor
     where d.studio_id = p_studio_id
       and d.estado = 'PENDIENTE'
       and (d.destino = p_revisor or (p_revisor = 'TENTARE' and d.creada_en < now() - interval '24 hours'))
       and d.autor_auth_user_id is distinct from p_por
       and (d.id = v_d.id
            or (v_d.mensaje_id is not null and d.mensaje_id = v_d.mensaje_id)
            or (v_d.comentario_id is not null and d.comentario_id = v_d.comentario_id)
            or (v_d.socia_denunciada_id is not null and d.socia_denunciada_id = v_d.socia_denunciada_id)
            or (p_accion = 'CERRAR_CONVERSACION' and d.conversacion_id = v_d.conversacion_id))
    returning d.id, d.motivo, d.denunciante_auth_user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'motivo', x.motivo, 'denunciante', x.denunciante_auth_user_id)), '[]'::jsonb)
    into v_cerradas
    from cerradas x;

  if p_accion = 'OCULTAR' and v_d.mensaje_id is not null then
    update public.mensajes m
       set oculto_en = now(), oculto_por = p_por
     where m.id = v_d.mensaje_id and m.studio_id = p_studio_id and m.oculto_en is null;
  elsif p_accion = 'OCULTAR' and v_d.socia_denunciada_id is not null then
    update public.socios s
       set amigas_suspendidas_en = now()
     where s.id = v_d.socia_denunciada_id and s.studio_id = p_studio_id and s.amigas_suspendidas_en is null;
  elsif p_accion = 'OCULTAR' then
    perform public.ocultar_comentario_comunidad(v_d.comentario_id, p_studio_id, true, p_por, p_revisor);
  elsif p_accion = 'CERRAR_CONVERSACION' then
    update public.conversaciones c
       set cerrada_en = now(), cerrada_por = p_por, cerrada_revisor = p_revisor
     where c.id = v_d.conversacion_id and c.studio_id = p_studio_id and c.cerrada_en is null;
  end if;

  return jsonb_build_object(
    'resultado', v_resultado,
    'ambito', v_d.ambito,
    'motivo', v_d.motivo,
    'mensajeId', v_d.mensaje_id,
    'comentarioId', v_d.comentario_id,
    'conversacionId', v_d.conversacion_id,
    'autor', v_d.autor_auth_user_id,
    'cerradas', v_cerradas
  );
end;
$function$;

revoke all on function public.resolver_denuncia(text, text, text, text, uuid) from public;
revoke all on function public.resolver_denuncia(text, text, text, text, uuid) from anon;
revoke all on function public.resolver_denuncia(text, text, text, text, uuid) from authenticated;
grant execute on function public.resolver_denuncia(text, text, text, text, uuid) to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.resolver_denuncia(text, text, text, text, uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.resolver_denuncia(text, text, text, text, uuid)', 'EXECUTE') then
    raise exception 'resolver_denuncia: solo service_role';
  end if;
end $$;
