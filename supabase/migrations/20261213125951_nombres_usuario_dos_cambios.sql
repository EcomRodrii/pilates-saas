-- La primera elección personal no consume los dos cambios posteriores.
alter table public.nombres_usuario
  add column elegido boolean not null default false,
  add column cambios smallint not null default 0 check (cambios between 0 and 2);

create function public.limitar_cambios_nombre_usuario() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.auth_user_id <> old.auth_user_id then
    raise exception 'La cuenta del nombre de usuario no se puede cambiar';
  end if;
  if lower(new.nombre) = lower(old.nombre) then
    new.nombre := old.nombre;
    new.elegido := old.elegido;
    new.cambios := old.cambios;
    return new;
  end if;
  if new.nombre !~ '^[[:alnum:]]{3,30}$' then
    raise exception 'Nombre de usuario no válido' using errcode = '23514';
  end if;
  if old.elegido and old.cambios >= 2 then
    raise exception 'USERNAME_CHANGE_LIMIT' using errcode = 'P0001';
  end if;
  new.elegido := true;
  new.cambios := case when old.elegido then old.cambios + 1 else 0 end;
  return new;
end;
$$;
revoke all on function public.limitar_cambios_nombre_usuario() from public, anon, authenticated;
grant execute on function public.limitar_cambios_nombre_usuario() to service_role;
create trigger nombres_usuario_limitar_cambios before update on public.nombres_usuario
for each row execute function public.limitar_cambios_nombre_usuario();
