-- Nombre de usuario de cada cuenta de Tentare (una cuenta = un nombre, en todos sus estudios).
--
-- Se genera solo, llamativo (p. ej. «LunaVeloz482»), y sirve para que las amigas se encuentren y se
-- añadan sin saber el nombre real. Solo lo escribe y lo lee el SERVIDOR: nadie del navegador tiene
-- permiso sobre la tabla (así no se puede listar quién existe).
create table if not exists public.nombres_usuario (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null check (char_length(nombre) between 3 and 30),
  creado_en timestamptz not null default now()
);
create unique index if not exists nombres_usuario_nombre_uq on public.nombres_usuario (lower(nombre));

alter table public.nombres_usuario enable row level security;
revoke all on table public.nombres_usuario from anon, authenticated;
grant select, insert, update, delete on table public.nombres_usuario to service_role;
create policy exige_doble_factor on public.nombres_usuario as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- A quien ya existe (alumnas con cuenta), se le da el suyo ahora. Quien llegue después lo recibe al abrir Amigas.
do $$
declare
  r record;
  adj text[] := array['Luna','Sol','Brisa','Coral','Nube','Ambar','Mar','Alba','Zen','Fénix','Lince','Trigo','Menta','Cielo','Roble','Aura','Bruma','Dalia','Olivo','Salvia'];
  ani text[] := array['Veloz','Fuerte','Ligera','Valiente','Serena','Audaz','Radiante','Salvaje','Feliz','Tenaz','Brava','Libre','Gacela','Zorro','Delfín','Colibrí','Lobo','Halcón','Panda','Koala'];
  n text;
  intentos int;
begin
  for r in select distinct auth_user_id from public.socios where auth_user_id is not null and borrado_en is null
           and auth_user_id in (select id from auth.users)
           and auth_user_id not in (select auth_user_id from public.nombres_usuario)
  loop
    intentos := 0;
    loop
      n := adj[1 + floor(random()*array_length(adj,1))::int] || ani[1 + floor(random()*array_length(ani,1))::int] || (100 + floor(random()*900))::int;
      begin
        insert into public.nombres_usuario (auth_user_id, nombre) values (r.auth_user_id, n);
        exit;
      exception when unique_violation then
        intentos := intentos + 1;
        if intentos > 20 then raise; end if;
      end;
    end loop;
  end loop;
end $$;
