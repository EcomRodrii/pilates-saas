-- Los identificadores nuevos son ASCII. Los antiguos se conservan: revisión, nunca renombrado (solo se unifican a minúsculas).
alter table public.nombres_usuario add column estado text not null default 'active'
  check (estado in ('active', 'pending_review', 'exception'));

create table public.nombres_usuario_reglas (
  tipo text not null check (tipo in ('reservado','estudio','abuso','permitido')),
  valor text not null check ((valor collate "C") ~ '^[a-z0-9]{3,20}$'),
  modo text not null default 'exacto' check (modo in ('exacto','contiene')),
  studio_id text references public.studios(id) on delete cascade,
  activo boolean not null default true,
  primary key (tipo, valor),
  check ((tipo = 'estudio') = (studio_id is not null)),
  check (tipo <> 'permitido' or modo = 'exacto')
);
create table public.nombres_usuario_revision (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  decision text not null check (decision in ('pending_review','exception')),
  cambio_gratuito boolean not null default true
);
alter table public.nombres_usuario_reglas enable row level security;
alter table public.nombres_usuario_revision enable row level security;
-- Invariante del proyecto: MFA restrictivo en toda tabla con RLS. Sin políticas
-- permisivas y sin grants al navegador, esto NO concede acceso a estas tablas.
create policy exige_doble_factor on public.nombres_usuario_reglas as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.nombres_usuario_revision as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
revoke all on public.nombres_usuario_reglas, public.nombres_usuario_revision from public, anon, authenticated;
grant select, insert, update, delete on public.nombres_usuario_reglas, public.nombres_usuario_revision to service_role;

insert into public.nombres_usuario_reglas(tipo,valor,modo) select 'reservado', v, 'contiene'
from unnest(array['tentare','admin','soporte','support','staff']) v;
-- Roles cortos: coincidencia completa (también con sufijo numérico), no subcadenas de «botanica» o «moderna».
insert into public.nombres_usuario_reglas(tipo,valor) select 'reservado', v
from unnest(array['mod','equipo','oficial','sistema','api','bot','owner','jefe']) v;
insert into public.nombres_usuario_reglas(tipo,valor) select 'abuso', v
from unnest(array['puta','puto','anal','sexo','nazi','hitler','mierda','idiota','imbecil','sex','xxx','nudes','naked','polla','cabron','cabrona','shit','bitch','slut','pedo']) v;
insert into public.nombres_usuario_reglas(tipo,valor,modo) select 'abuso', v, 'contiene'
from unnest(array['gilipollas','maricon','pendejo','hijoputa','heilhitler','nazismo','porno','porn','fuck','cunt','faggot','putamadre','comemierda','pedofilo','pedofilia','zoofilia','neonazi','whitepower']) v;
insert into public.nombres_usuario_reglas(tipo,valor) select 'permitido', v
from unnest(array['scunthorpe','analucia','analista','canal','computo','computacion','disputa','botanica','moderna','capitan']) v;

-- Dos lecturas del 1 (i/l), sin convertir letras reales ni transliterar Unicode.
create function public.variantes_nombre_usuario(p_nombre text) returns text[]
language sql immutable set search_path = '' as $$
  select array_agg(distinct v) from unnest(array[
    lower(p_nombre), regexp_replace(lower(p_nombre), '[0-9]+$', ''),
    translate(lower(p_nombre),'013457','oieast'), translate(lower(p_nombre),'013457','oleast'),
    translate(regexp_replace(lower(p_nombre),'[0-9]+$',''),'013457','oieast'),
    translate(regexp_replace(lower(p_nombre),'[0-9]+$',''),'013457','oleast')
  ]) v
$$;
create function public.nombre_usuario_permitido(p_nombre text) returns boolean
language sql stable set search_path = '' as $$
  select (p_nombre collate "C") ~ '^[a-z0-9]{3,20}$' and not exists (
    select 1 from public.nombres_usuario_reglas r
    where r.activo and r.tipo in ('reservado','estudio','abuso')
      and exists (select 1 from unnest(public.variantes_nombre_usuario(p_nombre)) v
        cross join unnest(public.variantes_nombre_usuario(r.valor)) rv
        where rv <> '' and (case when r.modo = 'contiene' then strpos(v,rv)>0 else v=rv end))
      and (r.tipo <> 'abuso' or not exists (
        select 1 from public.nombres_usuario_reglas a where a.activo and a.tipo='permitido'
          and a.valor = any(public.variantes_nombre_usuario(p_nombre))))
  )
$$;
create function public.estado_nombre_usuario(p_cuenta uuid, p_nombre text) returns text
language sql stable set search_path = '' as $$
  select case
    when exists (select 1 from public.nombres_usuario_revision r where r.auth_user_id=p_cuenta
      and r.nombre=p_nombre and r.decision='exception') then 'exception'
    when exists (select 1 from public.nombres_usuario_revision r where r.auth_user_id=p_cuenta
      and r.cambio_gratuito) or not public.nombre_usuario_permitido(p_nombre) then 'pending_review'
    else 'active' end
$$;

create or replace function public.limitar_cambios_nombre_usuario() returns trigger
language plpgsql set search_path = '' as $$
declare gratis boolean := false;
begin
  if tg_op = 'UPDATE' then
    if new.auth_user_id <> old.auth_user_id then raise exception 'USERNAME_ACCOUNT_IMMUTABLE'; end if;
    if new.nombre = old.nombre then
      new.elegido := old.elegido; new.cambios := old.cambios;
      new.estado := public.estado_nombre_usuario(old.auth_user_id,old.nombre);
      return new;
    end if;
  end if;
  -- Comprobar ANTES de lower: sin trim, NFKC, transliteración ni caracteres Unicode.
  if (new.nombre collate "C") !~ '^[A-Za-z0-9]{3,20}$' then
    raise exception 'USERNAME_FORMAT' using errcode='23514';
  end if;
  new.nombre := lower(new.nombre);
  if not public.nombre_usuario_permitido(new.nombre) and not exists (
    select 1 from public.nombres_usuario_revision r where r.auth_user_id=new.auth_user_id
      and r.nombre=new.nombre and r.decision='exception'
  ) then raise exception 'USERNAME_POLICY_DENIED' using errcode='P0001'; end if;
  if tg_op = 'UPDATE' then
    if new.nombre = old.nombre then
      new.elegido := old.elegido; new.cambios := old.cambios;
      new.estado := public.estado_nombre_usuario(old.auth_user_id,old.nombre);
      return new;
    end if;
    gratis := public.estado_nombre_usuario(old.auth_user_id,old.nombre)='pending_review'
      or exists (select 1 from public.nombres_usuario_revision r where r.auth_user_id=old.auth_user_id and r.cambio_gratuito);
    if not gratis and old.elegido and old.cambios >= 2 then
      raise exception 'USERNAME_CHANGE_LIMIT' using errcode='P0001';
    end if;
    new.elegido := true;
    new.cambios := old.cambios + case when not gratis and old.elegido then 1 else 0 end;
    delete from public.nombres_usuario_revision r where r.auth_user_id=new.auth_user_id
      and not (r.nombre=new.nombre and r.decision='exception');
    update public.nombres_usuario_revision set cambio_gratuito=false where auth_user_id=new.auth_user_id;
  else
    new.elegido := false; new.cambios := 0;
  end if;
  new.estado := public.estado_nombre_usuario(new.auth_user_id,new.nombre);
  return new;
end $$;
drop trigger nombres_usuario_limitar_cambios on public.nombres_usuario;
-- Los generados al principio llevan mayúsculas («LunaVeloz482»): es el mismo identificador (la unicidad ya es
-- `lower(nombre)`), así que se guardan en minúsculas en vez de mandarlos a revisión. Aquí, sin trigger: con el
-- anterior el cambio se deshace en silencio y con el nuevo contaría como elección de la alumna.
update public.nombres_usuario set nombre = lower(nombre)
where (nombre collate "C") ~ '^[A-Za-z0-9]{3,20}$' and nombre <> lower(nombre);
create trigger nombres_usuario_limitar_cambios before insert or update on public.nombres_usuario
for each row execute function public.limitar_cambios_nombre_usuario();
-- Calcula `estado`. No altera nombre, elegido ni cambios.
update public.nombres_usuario set nombre=nombre;
create index nombres_usuario_revision_pendiente on public.nombres_usuario(auth_user_id) where estado='pending_review';

-- El endpoint nuevo depende de esta RPC: si falta la migración, la edición falla cerrada.
create function public.cambiar_nombre_usuario(p_auth_user_id uuid,p_nombre text)
returns table(nombre text,elegido boolean,cambios smallint,estado text)
language sql volatile set search_path = '' as $$
  update public.nombres_usuario n set nombre=p_nombre where n.auth_user_id=p_auth_user_id
  returning n.nombre,n.elegido,n.cambios,n.estado
$$;

-- Solo operadores internos, decisión y auditoría en la MISMA transacción. Nunca permisos de un estudio.
create function public.moderar_nombre_usuario(p_actor uuid,p_accion text,p_motivo text,
  p_cuenta uuid default null,p_nombre text default null,p_tipo text default null,
  p_modo text default 'exacto',p_studio text default null,p_activo boolean default true)
returns void language plpgsql set search_path = '' as $$
declare actor text; anterior jsonb; posterior jsonb; actual public.nombres_usuario%rowtype;
begin
  select a.nombre into actor from public.plataforma_admin a where a.auth_user_id=p_actor and a.activo
    and exists (select 1 from public.plataforma_permiso p where p.auth_user_id=a.auth_user_id and p.permiso in ('app.moderate','admin.full'));
  if actor is null then raise exception 'MODERATION_FORBIDDEN' using errcode='42501'; end if;
  if p_motivo is null or char_length(trim(p_motivo)) not between 10 and 1000 then
    raise exception 'MODERATION_REASON_REQUIRED' using errcode='22023'; end if;
  -- Serializa reglas y decisiones entre operadores. Las ediciones siguen bloqueando su propia fila.
  perform pg_advisory_xact_lock(3092,1);
  if p_accion='regla' then
    if p_nombre is null or p_tipo is null or p_modo is null or p_activo is null then
      raise exception 'MODERATION_INVALID_RULE' using errcode='22023'; end if;
    select to_jsonb(r) into anterior from public.nombres_usuario_reglas r where r.tipo=p_tipo and r.valor=p_nombre;
    insert into public.nombres_usuario_reglas(tipo,valor,modo,studio_id,activo)
      values(p_tipo,p_nombre,p_modo,p_studio,p_activo)
      on conflict(tipo,valor) do update set modo=excluded.modo,studio_id=excluded.studio_id,activo=excluded.activo;
    select to_jsonb(r) into posterior from public.nombres_usuario_reglas r where r.tipo=p_tipo and r.valor=p_nombre;
    update public.nombres_usuario set nombre=nombre
      where estado is distinct from public.estado_nombre_usuario(auth_user_id,nombre);
  else
    select * into actual from public.nombres_usuario where auth_user_id=p_cuenta for update;
    if not found then raise exception 'MODERATION_ACCOUNT_NOT_FOUND' using errcode='22023'; end if;
    select to_jsonb(r) into anterior from public.nombres_usuario_revision r where r.auth_user_id=p_cuenta;
    if p_accion='revisar' then
      insert into public.nombres_usuario_revision values(p_cuenta,actual.nombre,'pending_review',true)
        on conflict(auth_user_id) do update set nombre=excluded.nombre,decision=excluded.decision,cambio_gratuito=true;
    elsif p_accion='excepcion' then
      -- Puede conservarse un legado Unicode; nunca elegir un identificador Unicode nuevo.
      if p_nombre is null or (p_nombre<>actual.nombre and (p_nombre collate "C") !~ '^[a-z0-9]{3,20}$') then
        raise exception 'USERNAME_FORMAT' using errcode='23514'; end if;
      insert into public.nombres_usuario_revision values(p_cuenta,p_nombre,'exception',actual.estado='pending_review')
        on conflict(auth_user_id) do update set nombre=excluded.nombre,decision=excluded.decision,
          cambio_gratuito=public.nombres_usuario_revision.cambio_gratuito or excluded.cambio_gratuito;
    elsif p_accion='revocar' then
      delete from public.nombres_usuario_revision where auth_user_id=p_cuenta;
    else raise exception 'MODERATION_INVALID_ACTION' using errcode='22023'; end if;
    update public.nombres_usuario set nombre=nombre where auth_user_id=p_cuenta;
    select to_jsonb(r) into posterior from public.nombres_usuario_revision r where r.auth_user_id=p_cuenta;
  end if;
  insert into public.plataforma_auditoria(actor_auth_user_id,actor_nombre,accion,objetivo_tipo,objetivo_id,resumen,antes,despues)
    values(p_actor,actor,'usuario.'||p_accion,'nombre_usuario',coalesce(p_cuenta::text,p_tipo||':'||p_nombre),trim(p_motivo),anterior,posterior);
end $$;

revoke all on function public.variantes_nombre_usuario(text),public.nombre_usuario_permitido(text),
  public.estado_nombre_usuario(uuid,text),public.cambiar_nombre_usuario(uuid,text),
  public.moderar_nombre_usuario(uuid,text,text,uuid,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.variantes_nombre_usuario(text),public.nombre_usuario_permitido(text),
  public.estado_nombre_usuario(uuid,text),public.cambiar_nombre_usuario(uuid,text),
  public.moderar_nombre_usuario(uuid,text,text,uuid,text,text,text,text,boolean) to service_role;
notify pgrst,'reload schema';
