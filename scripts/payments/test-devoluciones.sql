-- SOLO una BD PostgreSQL local vacía. Stubs de las funciones de sesión:
-- comprueba esta migración y su RLS; no sustituye la integración Supabase completa.
\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.studios(id text primary key);
create function public.current_studio_id() returns text language sql stable as $$select current_setting('test.studio',true)$$;
create function public.current_rol() returns text language sql stable as $$select current_setting('test.rol',true)$$;
\ir ../../supabase/migrations/20261216111601_payments_devoluciones.sql
insert into public.studios values ('studio_a'),('studio_b');
insert into public.payments_devoluciones(id,studio_id,recibo_id,stripe_account_id,payment_intent_id,importe_centimos,moneda,actor_id)
values ('12345678-1234-1234-1234-123456789012','studio_a','rec_a','acct_a','pi_a',1000,'eur','11111111-1111-1111-1111-111111111111'),
('22345678-1234-1234-1234-123456789012','studio_b','rec_b','acct_b','pi_b',1000,'eur','22222222-2222-2222-2222-222222222222');
do $$begin
 begin
 insert into public.payments_devoluciones select '32345678-1234-1234-1234-123456789012',studio_id,recibo_id,stripe_account_id,payment_intent_id,importe_centimos,moneda,actor_id,estado,null,now(),now() from public.payments_devoluciones where studio_id='studio_a';
 raise exception 'Se permitió duplicar la devolución activa';
 exception when unique_violation then null;end;
end$$;
set local role authenticated;
set local test.studio='studio_a';set local test.rol='PROPIETARIO';
do $$begin
 if (select count(*) from public.payments_devoluciones)<>1 then raise exception 'Fuga entre estudios';end if;
 if exists(select from public.payments_devoluciones where studio_id='studio_b') then raise exception 'Acceso cruzado';end if;
 begin update public.payments_devoluciones set importe_centimos=1;raise exception 'Escritura directa permitida';exception when insufficient_privilege then null;end;
end$$;
set local test.rol='INSTRUCTOR';
do $$begin if exists(select from public.payments_devoluciones) then raise exception 'Instructor con acceso';end if;end$$;
set local test.rol='RECEPCION';set local test.studio='studio_b';
do $$begin if (select count(*) from public.payments_devoluciones)<>1 or exists(select from public.payments_devoluciones where studio_id='studio_a') then raise exception 'Recepción cruza estudios';end if;end$$;
reset role;
rollback;
\echo 'OK: RLS de dos estudios, permisos de lectura/escritura y bloqueo de devolución activa'
