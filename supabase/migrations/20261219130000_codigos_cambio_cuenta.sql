-- Cambiar el email o la contraseña de la cuenta desde la app de alumna (19-dic), con un código que comprueba
-- el SERVIDOR. Sin depender de «Secure password change» de GoTrue (apagado en este proyecto, y aun encendido
-- no pide nada a una sesión de menos de 24 h) ni de enlaces que en la app nativa se abren en Safari.
--
--   · contraseña: un código al email de la cuenta.
--   · email: un código al email de la cuenta Y otro al nuevo, los dos en la misma fila. Quien tenga la
--     sesión robada no puede llevarse la cuenta a su buzón sin el buzón de ella.
--
-- Mismo patrón que `codigos_correo_doble_factor`: HMAC con secreto del servidor (atado a la cuenta, el
-- propósito y el email destino), intentos contados con el candado de la fila y gasto con compare-and-set.
-- Solo servidor (service_role); el navegador no ve la tabla ni las funciones.
set local lock_timeout = '8s';

create table if not exists public.codigos_cambio_cuenta (
  auth_user_id      uuid not null references auth.users(id) on delete cascade,
  proposito         text not null check (proposito in ('contrasena', 'email')),
  email_nuevo       text check (email_nuevo is null or length(email_nuevo) between 3 and 320),
  codigo_hash       text not null,
  codigo_nuevo_hash text,
  intentos          int not null default 0 check (intentos >= 0),
  enviado_en        timestamptz not null default now(),
  caduca_en         timestamptz not null,
  usado_en          timestamptz,
  primary key (auth_user_id, proposito),
  -- El cambio de email lleva siempre su destino y su segundo código; el de contraseña, ninguno.
  constraint codigos_cambio_cuenta_forma check (
    (proposito = 'email') = (email_nuevo is not null and codigo_nuevo_hash is not null)
    and (proposito = 'contrasena') = (email_nuevo is null and codigo_nuevo_hash is null)
  )
);

alter table public.codigos_cambio_cuenta enable row level security;
revoke all on table public.codigos_cambio_cuenta from public, anon, authenticated;
grant select, insert, update, delete on table public.codigos_cambio_cuenta to service_role;

-- Cuenta un intento con la fila bloqueada y devuelve los hashes solo si el código sigue vivo.
create or replace function public.intento_codigo_cambio_cuenta(p_usuario uuid, p_proposito text, p_max_intentos int)
returns table (estado text, codigo_hash text, codigo_nuevo_hash text, email_nuevo text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fila public.codigos_cambio_cuenta;
begin
  select c.* into v_fila from public.codigos_cambio_cuenta c
   where c.auth_user_id = p_usuario and c.proposito = p_proposito
   for update;
  if v_fila.auth_user_id is null or v_fila.usado_en is not null then
    return query select 'sin_codigo'::text, null::text, null::text, null::text;
    return;
  end if;
  if v_fila.caduca_en <= now() then
    return query select 'caducado'::text, null::text, null::text, null::text;
    return;
  end if;
  if v_fila.intentos >= p_max_intentos then
    return query select 'agotado'::text, null::text, null::text, null::text;
    return;
  end if;
  update public.codigos_cambio_cuenta c set intentos = c.intentos + 1
   where c.auth_user_id = p_usuario and c.proposito = p_proposito;
  return query select 'vivo'::text, v_fila.codigo_hash, v_fila.codigo_nuevo_hash, v_fila.email_nuevo;
end;
$$;

-- Gasta el código (una sola vez): solo si es el mismo que se comprobó, sigue vivo y se contó su intento.
create or replace function public.gastar_codigo_cambio_cuenta(p_usuario uuid, p_proposito text, p_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gastado uuid;
begin
  update public.codigos_cambio_cuenta c set usado_en = now()
   where c.auth_user_id = p_usuario and c.proposito = p_proposito and c.codigo_hash = p_hash
     and c.usado_en is null and c.caduca_en > now() and c.intentos > 0
  returning c.auth_user_id into v_gastado;
  return v_gastado is not null;
end;
$$;

revoke all on function public.intento_codigo_cambio_cuenta(uuid, text, int) from public, anon;
revoke all on function public.intento_codigo_cambio_cuenta(uuid, text, int) from authenticated;
grant execute on function public.intento_codigo_cambio_cuenta(uuid, text, int) to service_role;
revoke all on function public.gastar_codigo_cambio_cuenta(uuid, text, text) from public, anon;
revoke all on function public.gastar_codigo_cambio_cuenta(uuid, text, text) from authenticated;
grant execute on function public.gastar_codigo_cambio_cuenta(uuid, text, text) to service_role;
