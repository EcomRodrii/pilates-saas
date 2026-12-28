-- Antes de cerrar una cuenta vinculada del plan gratis (lib/billing/aviso-cierre-vinculo.ts): aviso 48 h antes y
-- revisión manual de los vínculos dudosos. Aditiva. Hay que aplicarla ANTES de desplegar el código.
alter table public.vinculos_cuentas_gratis
  add column if not exists revisado_en timestamptz,
  add column if not exists revisado_por text;

create table if not exists public.avisos_cierre_vinculo (
  owner_auth_user_id uuid not null,
  -- La fecha de cierre heredada: un margen nuevo vuelve a avisar.
  cierra_el date not null,
  -- Ciclo del interruptor con el que salió: cada encendido avisa de nuevo y las filas anteriores quedan de historial.
  ciclo bigint not null,
  studio_id text not null references public.studios(id) on delete cascade,
  -- El plazo que dice el correo: 48 h, o el margen entero con un vínculo dudoso.
  horas integer not null,
  reclamado_en timestamptz not null default now(),
  -- El plazo cuenta desde aquí.
  enviado_en timestamptz,
  primary key (owner_auth_user_id, cierra_el, ciclo)
);

create index if not exists avisos_cierre_vinculo_studio_id_idx on public.avisos_cierre_vinculo (studio_id);

alter table public.avisos_cierre_vinculo enable row level security;
revoke all on public.avisos_cierre_vinculo from public, anon, authenticated;
grant select, insert, update on public.avisos_cierre_vinculo to service_role;

create policy exige_doble_factor on public.avisos_cierre_vinculo as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- El interruptor del aviso y cierre de cuentas vinculadas. Una sola fila, nace APAGADO; nada lo enciende solo.
-- Encender:  update public.interruptor_cierre_vinculo set encendido = true,  cambiado_por = '<quién>' where id;
-- Apagar:    update public.interruptor_cierre_vinculo set encendido = false, cambiado_por = '<quién>' where id;
create table if not exists public.interruptor_cierre_vinculo (
  id boolean primary key default true check (id),
  encendido boolean not null default false,
  -- Solo lo mueve el disparador: +1 en cada paso de apagado a encendido.
  ciclo bigint not null default 0,
  cambiado_en timestamptz not null default now(),
  cambiado_por text
);
insert into public.interruptor_cierre_vinculo (id) values (true) on conflict (id) do nothing;

create or replace function public.ciclo_interruptor_cierre_vinculo() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.ciclo := old.ciclo + case when new.encendido and not old.encendido then 1 else 0 end;
  new.cambiado_en := now();
  return new;
end;
$$;
revoke all on function public.ciclo_interruptor_cierre_vinculo() from public, anon, authenticated;

drop trigger if exists ciclo_monotonico on public.interruptor_cierre_vinculo;
create trigger ciclo_monotonico before update on public.interruptor_cierre_vinculo
  for each row execute function public.ciclo_interruptor_cierre_vinculo();

alter table public.interruptor_cierre_vinculo enable row level security;
-- Sin insert ni delete para nadie de la app: borrar y recrear la fila reiniciaría el ciclo.
revoke all on public.interruptor_cierre_vinculo from public, anon, authenticated, service_role;
grant select, update on public.interruptor_cierre_vinculo to service_role;

create policy exige_doble_factor on public.interruptor_cierre_vinculo as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Un aviso solo se apunta, se retoma o se confirma con el interruptor encendido y en SU ciclo. El `for share` retiene un
-- apagado hasta que esta escritura acabe; lo que empiece después ya lo ve apagado.
create or replace function public.aviso_vinculo_en_ciclo_vigente() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.interruptor_cierre_vinculo where id and encendido and ciclo = new.ciclo for share;
  if not found then
    raise exception 'interruptor apagado o ciclo % no vigente', new.ciclo;
  end if;
  return new;
end;
$$;
revoke all on function public.aviso_vinculo_en_ciclo_vigente() from public, anon, authenticated;

drop trigger if exists solo_ciclo_vigente on public.avisos_cierre_vinculo;
create trigger solo_ciclo_vigente before insert or update on public.avisos_cierre_vinculo
  for each row execute function public.aviso_vinculo_en_ciclo_vigente();

-- El cierre de una cuenta vinculada: en la misma transacción se comprueba el interruptor (retenido con `for share`), el
-- aviso de ese ciclo ya vencido y se cierra. `false` = no se ha cerrado.
create or replace function public.cerrar_gratis_vinculada(p_studio text, p_owner uuid, p_cierra_el date, p_ciclo bigint)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform 1 from public.interruptor_cierre_vinculo where id and encendido and ciclo = p_ciclo for share;
  if not found then return false; end if;
  update public.studios set subscription_status = 'gratis_cerrado'
   where id = p_studio and owner_auth_user_id = p_owner and subscription_status = 'gratis'
     and exists (select 1 from public.avisos_cierre_vinculo a
                  where a.owner_auth_user_id = p_owner and a.cierra_el = p_cierra_el and a.ciclo = p_ciclo
                    and a.enviado_en + make_interval(hours => a.horas) <= now());
  return found;
end;
$$;
revoke all on function public.cerrar_gratis_vinculada(text, uuid, date, bigint) from public, anon, authenticated;
grant execute on function public.cerrar_gratis_vinculada(text, uuid, date, bigint) to service_role;
