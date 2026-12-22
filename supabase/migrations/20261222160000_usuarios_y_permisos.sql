-- Usuarios y permisos: usuario (acceso) separado de instructora (da clases), quitar y devolver
-- acceso, protección de la ficha de la cuenta propietaria y transferencia de la propiedad.
--
-- No cambia el acceso de nadie: `da_clases` nace a true (todas siguen como hoy) y
-- `acceso_bloqueado` a false. Ninguna fila existente se toca.

alter table public.instructores
  add column if not exists da_clases boolean not null default true,
  add column if not exists acceso_bloqueado boolean not null default false,
  -- La cuenta a la que se le quitó el acceso desde esta ficha: no puede volver a unirse a la
  -- sede por otra ficha. Sin FK a auth.users a propósito: borrar la cuenta no debe fallar.
  add column if not exists cuenta_bloqueada uuid,
  -- Mientras estaba sin acceso cambió el correo o se reactivó la ficha: la cuenta anterior ya no se enlaza sola.
  add column if not exists enlace_caducado boolean not null default false;

alter table public.instructores drop constraint if exists instructores_bloqueada_sin_cuenta;
alter table public.instructores add constraint instructores_bloqueada_sin_cuenta
  check (not (acceso_bloqueado and auth_user_id is not null));

comment on column public.instructores.da_clases is 'Instructora: da clases. Independiente de tener usuario.';
comment on column public.instructores.acceso_bloqueado is 'Se le ha quitado el acceso: la ficha no puede vincularse a ninguna cuenta hasta devolvérselo.';

create or replace function public.instructores_guardia_acceso()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_duena uuid;
  v_caduca boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_caduca := old.acceso_bloqueado and new.cuenta_bloqueada is not null
      and (lower(btrim(coalesce(new.email, ''))) is distinct from lower(btrim(coalesce(old.email, '')))
           or (old.activo is false and new.activo is not false));
  end if;

  -- Vale para cualquiera, servidor incluido: una cuenta a la que se le quitó el acceso no
  -- vuelve a la sede por ninguna vía (invitación, app, cadena, ficha nueva).
  if new.auth_user_id is not null and exists (
    select 1 from public.instructores i
     where i.studio_id = new.studio_id and i.cuenta_bloqueada = new.auth_user_id and i.id <> new.id
  ) then
    raise exception 'CUENTA_BLOQUEADA' using errcode = '23514';
  end if;

  if public.es_llamada_servicio() then
    if v_caduca then new.enlace_caducado := true; end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.acceso_bloqueado or new.cuenta_bloqueada is not null or new.enlace_caducado then
      raise exception 'El bloqueo de acceso solo lo cambia el servidor' using errcode = '42501';
    end if;
  elsif new.acceso_bloqueado is distinct from old.acceso_bloqueado
     or new.cuenta_bloqueada is distinct from old.cuenta_bloqueada
     or new.enlace_caducado is distinct from old.enlace_caducado then
    raise exception 'El bloqueo de acceso solo lo cambia el servidor' using errcode = '42501';
  end if;

  -- La ficha manda sobre `owner_auth_user_id` en current_rol(): solo la propia dueña puede
  -- tocar su rol, su alta, su cuenta o su sede.
  select s.owner_auth_user_id into v_duena from public.studios s where s.id = new.studio_id;
  if v_duena is not null and auth.uid() is distinct from v_duena then
    if tg_op = 'INSERT' then
      if new.auth_user_id = v_duena then
        raise exception 'La ficha de la cuenta propietaria solo la cambia ella' using errcode = '42501';
      end if;
    elsif (old.auth_user_id = v_duena or new.auth_user_id = v_duena)
      and (new.rol, new.activo, new.auth_user_id, new.studio_id)
          is distinct from (old.rol, old.activo, old.auth_user_id, old.studio_id) then
      raise exception 'La ficha de la cuenta propietaria solo la cambia ella' using errcode = '42501';
    end if;
  end if;

  if v_caduca then new.enlace_caducado := true; end if;
  return new;
end;
$$;

revoke all on function public.instructores_guardia_acceso() from public, anon, authenticated;

drop trigger if exists trg_instructores_guardia_acceso on public.instructores;
create trigger trg_instructores_guardia_acceso
  before insert or update on public.instructores
  for each row execute function public.instructores_guardia_acceso();

-- ── Quitar y devolver el acceso ────────────────────────────────────────────
create or replace function public.usuarios_cambiar_acceso(
  p_studio_id text, p_instructor_id text, p_actor_uid uuid, p_actor_rol text, p_quitar boolean
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ficha public.instructores%rowtype;
  v_duena uuid;
begin
  -- La fila del estudio se bloquea para no cruzarse con una transferencia de propiedad.
  select s.owner_auth_user_id into v_duena from public.studios s where s.id = p_studio_id for update;
  select * into v_ficha from public.instructores i
   where i.id = p_instructor_id and i.studio_id = p_studio_id for update;
  if not found then
    raise exception 'FICHA_NO_ENCONTRADA';
  end if;
  if not (p_actor_rol = 'PROPIETARIO'
          or (p_actor_rol = 'MANAGER' and v_ficha.rol in ('RECEPCION', 'INSTRUCTOR'))) then
    raise exception 'SIN_PERMISO' using errcode = '42501';
  end if;

  -- Ya quitado: no se vuelve a anotar. Si no, gerencia «quitaría» encima de un bloqueo de la
  -- propietaria y pasaría a poder devolverlo.
  if p_quitar and v_ficha.acceso_bloqueado then
    return v_ficha.nombre;
  end if;

  if p_quitar then
    if v_ficha.auth_user_id = v_duena then raise exception 'ES_LA_PROPIETARIA'; end if;
    if v_ficha.auth_user_id = p_actor_uid then raise exception 'ES_TU_CUENTA'; end if;
    update public.instructores
       set cuenta_bloqueada = coalesce(auth_user_id, cuenta_bloqueada),
           auth_user_id = null,
           acceso_bloqueado = true,
           enlace_caducado = false
     where id = v_ficha.id and studio_id = p_studio_id;
    -- Sus seguimientos pendientes pasan a no ser de nadie: los ve todo el mostrador.
    if v_ficha.auth_user_id is not null then
      update public.tareas set asignada_a = null
       where studio_id = p_studio_id and estado = 'PENDIENTE' and asignada_a = v_ficha.auth_user_id;
    end if;
  else
    -- Gerencia solo deshace lo que quitó gerencia, y con el rol que tenía entonces: un bloqueo
    -- de la propietaria, o un rol cambiado mientras estaba fuera, lo resuelve ella.
    if p_actor_rol = 'MANAGER' and (
      select a.actor_rol || ':' || (a.contexto ->> 'rol') from public.auditoria_estudio a
       where a.studio_id = p_studio_id and a.tabla = 'instructores' and a.fila_id = v_ficha.id
         and a.contexto ->> 'accion' = 'ACCESO_QUITADO'
       order by a.id desc limit 1
    ) is distinct from 'MANAGER:' || v_ficha.rol::text then
      raise exception 'SIN_PERMISO' using errcode = '42501';
    end if;
    -- Vuelve la misma cuenta con el mismo rol. Si la cuenta se borró entretanto, o a la ficha se le
    -- cambió el correo (puede ser ya de otra persona), queda libre para invitar.
    update public.instructores
       set acceso_bloqueado = false,
           cuenta_bloqueada = null,
           enlace_caducado = false,
           auth_user_id = coalesce(auth_user_id,
             (select u.id from auth.users u
               where u.id = v_ficha.cuenta_bloqueada and not v_ficha.enlace_caducado))
     where id = v_ficha.id and studio_id = p_studio_id;
  end if;

  insert into public.auditoria_estudio
    (studio_id, actor_uid, actor_rol, origen, tabla, fila_id, operacion, cambios, contexto)
  values
    (p_studio_id, p_actor_uid, p_actor_rol, 'servidor', 'instructores', v_ficha.id, 'UPDATE',
     array['acceso_bloqueado'],
     jsonb_build_object('accion', case when p_quitar then 'ACCESO_QUITADO' else 'ACCESO_DEVUELTO' end,
                        'nombre', v_ficha.nombre, 'rol', v_ficha.rol));
  return v_ficha.nombre;
end;
$$;

revoke all on function public.usuarios_cambiar_acceso(text, text, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.usuarios_cambiar_acceso(text, text, uuid, text, boolean) to service_role;

-- ── Transferir la propiedad ────────────────────────────────────────────────
-- La reautenticación la comprueba la ruta (necesita el token). Aquí, todo lo demás.
create or replace function public.usuarios_transferir_propiedad(
  p_studio_id text, p_instructor_id text, p_actor_uid uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_duena uuid;
  v_cadena text;
  v_destino public.instructores%rowtype;
  v_anterior public.instructores%rowtype;
  v_email text;
  v_nombre text;
  v_id_anterior text;
begin
  select s.owner_auth_user_id, s.cadena_id into v_duena, v_cadena
    from public.studios s where s.id = p_studio_id for update;
  if v_duena is null or v_duena is distinct from p_actor_uid then
    raise exception 'NO_ES_LA_PROPIETARIA' using errcode = '42501';
  end if;

  select * into v_destino from public.instructores i
   where i.id = p_instructor_id and i.studio_id = p_studio_id for update;
  if not found then raise exception 'FICHA_NO_ENCONTRADA'; end if;
  if v_destino.activo is false or v_destino.auth_user_id is null or v_destino.acceso_bloqueado then
    raise exception 'DESTINO_SIN_ACCESO';
  end if;
  if v_destino.auth_user_id = p_actor_uid then raise exception 'ES_TU_CUENTA'; end if;
  if not exists (select 1 from auth.users u where u.id = v_destino.auth_user_id and u.email_confirmed_at is not null) then
    raise exception 'DESTINO_SIN_CORREO_CONFIRMADO';
  end if;

  -- El plan y la facturación de Tentare van por cadena y por dueña: con varias sedes, mover
  -- una sola partiría el grupo. Eso se hace con soporte.
  if (select count(*) from public.studios s
       where s.owner_auth_user_id = p_actor_uid or (v_cadena is not null and s.cadena_id = v_cadena)) <> 1 then
    raise exception 'VARIAS_SEDES';
  end if;

  update public.studios set owner_auth_user_id = v_destino.auth_user_id where id = p_studio_id;
  if v_cadena is not null then
    update public.cadenas set owner_auth_user_id = v_destino.auth_user_id
     where id = v_cadena and owner_auth_user_id = p_actor_uid;
  end if;
  update public.instructores set rol = 'PROPIETARIO' where id = v_destino.id and studio_id = p_studio_id;

  -- La anterior se queda como responsable de sede (nunca con más de lo que tenía).
  select u.email, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), '') into v_email, v_nombre
    from auth.users u where u.id = p_actor_uid;
  select * into v_anterior from public.instructores i
   where i.studio_id = p_studio_id
     and (i.auth_user_id = p_actor_uid
          or (i.auth_user_id is null and lower(i.email) = lower(v_email)))
   order by (i.auth_user_id = p_actor_uid) desc nulls last limit 1 for update;
  if found then
    v_id_anterior := v_anterior.id;
    update public.instructores
       set rol = 'MANAGER', activo = true, auth_user_id = p_actor_uid,
           acceso_bloqueado = false, cuenta_bloqueada = null
     where id = v_anterior.id and studio_id = p_studio_id;
  else
    v_id_anterior := 'ins-' || gen_random_uuid()::text;
    insert into public.instructores (id, studio_id, nombre, email, rol, activo, auth_user_id, da_clases)
    values (v_id_anterior, p_studio_id, coalesce(v_nombre, split_part(v_email, '@', 1), 'Sin nombre'),
            v_email, 'MANAGER', true, p_actor_uid, false);
  end if;

  -- Sus claves e integraciones creadas como dueña dejan de valer.
  update public.api_claves set revocada_en = now(), revocada_por = p_actor_uid
   where studio_id = p_studio_id and creada_por = p_actor_uid and revocada_en is null;
  update public.oauth_tokens set revocado_en = now()
   where studio_id = p_studio_id and auth_user_id = p_actor_uid and revocado_en is null;

  insert into public.auditoria_estudio
    (studio_id, actor_uid, actor_rol, origen, tabla, fila_id, operacion, cambios, contexto)
  values
    (p_studio_id, p_actor_uid, 'PROPIETARIO', 'servidor', 'instructores', v_destino.id, 'UPDATE',
     array['rol'],
     jsonb_build_object('accion', 'PROPIEDAD_TRANSFERIDA', 'nombre', v_destino.nombre, 'anterior', v_id_anterior));
end;
$$;

revoke all on function public.usuarios_transferir_propiedad(text, text, uuid) from public, anon, authenticated;
grant execute on function public.usuarios_transferir_propiedad(text, text, uuid) to service_role;

-- ── Quien no da clases no se propone como sustituta ────────────────────────
-- Se parchea la definición vigente en vez de reescribirla, para no deshacer lo que otras
-- migraciones le hayan puesto. Si el texto esperado no está, la migración falla.
do $$
declare
  v_def text := pg_get_functiondef('public.rankear_candidatas(text, text)'::regprocedure);
begin
  if position('i.da_clases' in v_def) > 0 then return; end if;
  if position('AND i.activo = true' in v_def) = 0 then
    raise exception 'rankear_candidatas ya no filtra por i.activo: revisar da_clases a mano';
  end if;
  execute replace(v_def, 'AND i.activo = true', E'AND i.activo = true\n    AND i.da_clases');
end $$;

-- ── Eliminar a una persona a la que se le quitó el acceso ──────────────────
-- La supresión encuentra la cuenta apartada y limpia el bloqueo en su misma transacción, sin
-- volver a enlazarla antes: si algo falla, la ficha queda como estaba. Se parchea la definición
-- vigente con anclas de código, que valen con o sin comentarios en la función guardada.
do $$
declare
  v_def text := pg_get_functiondef('public.anonimizar_instructor(text, text, uuid)'::regprocedure);
  v_cambios constant text[][] := array[
    ['i.activo, i.auth_user_id', 'i.activo, i.auth_user_id, i.cuenta_bloqueada'],
    ['v_uid := coalesce(v_ficha.auth_user_id,',
     'v_uid := coalesce(v_ficha.auth_user_id, (select u.id from auth.users u where u.id = v_ficha.cuenta_bloqueada),'],
    ['telefono = null, auth_user_id = null,',
     'telefono = null, auth_user_id = null, cuenta_bloqueada = null, acceso_bloqueado = false,']
  ];
  v_cambio text[];
begin
  if position('v_ficha.cuenta_bloqueada' in v_def) > 0 then return; end if;
  foreach v_cambio slice 1 in array v_cambios loop
    if (length(v_def) - length(replace(v_def, v_cambio[1], ''))) <> length(v_cambio[1]) then
      raise exception 'anonimizar_instructor ya no tiene exactamente una vez «%»: revisar a mano', v_cambio[1];
    end if;
    v_def := replace(v_def, v_cambio[1], v_cambio[2]);
  end loop;
  execute v_def;
end $$;

-- ── Purga de un estudio ────────────────────────────────────────────────────
-- Al desenlazar al equipo se suelta también la cuenta apartada: si no, contaría como vínculo y esa
-- cuenta no se borraría nunca. El bloqueo se mantiene, así que nadie vuelve a unirse a esa ficha.
do $$
declare
  v_ancla constant text := 'telefono = null, auth_user_id = null,';
  v_def text := pg_get_functiondef('public.purgar_estudio_vencido(text, boolean)'::regprocedure);
begin
  if position('cuenta_bloqueada' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) <> length(v_ancla) then
    raise exception 'purgar_estudio_vencido ya no tiene exactamente una vez «%»: revisar a mano', v_ancla;
  end if;
  execute replace(v_def, v_ancla, v_ancla || ' cuenta_bloqueada = null,');
end $$;
