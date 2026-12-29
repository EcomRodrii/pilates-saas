-- ─────────────────────────────────────────────────────────────────────────────
-- `codigos_pago_clase`: el código de un solo uso con el que alguien sin sesión demuestra
-- que es suyo el correo de un pago de clase ya empezado (29-dic-2026).
--
-- Solo se pide cuando ya hay un pago de esa clase con ese correo, nunca en una compra
-- normal. No abre sesión ni da acceso a nada más: vale para seguir con el pago de ESA
-- clase en ESE estudio.
--   · una fila por petición. `id` es un valor al azar que solo recibe quien pidió el
--     código: sin él, el código no sirve, y nadie puede gastar los intentos de otra persona;
--   · `codigo_hash` es un HMAC con un secreto del servidor, atado al propósito, al estudio,
--     a la clase, al correo y a esa petición. Ni el código ni el correo se guardan;
--   · caduca a los 10 minutos, admite 5 intentos y se gasta al acertar (`usado_en`).
--
-- ORDEN: después de 20261229150000 (`intenciones_pago_clase`) y ANTES de desplegar el
-- código que la usa. Sin ella no se cae nada: no se manda ningún código y el pago
-- empezado se queda como estaba.
--
-- REVERSIBLE, sin pérdida de datos de negocio (antes que `intenciones_pago_clase`, a la
-- que apunta):
--   drop table if exists public.codigos_pago_clase;
--
-- Supresión (RGPD): CONSERVAR. `anonimizar_socio` no la toca: no lleva correo, nombre ni
-- ficha, y cada fila se borra sola al día siguiente (cron diario
-- `conciliar-cobros-vigilancia`) o con su intención.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.codigos_pago_clase (
  id           text primary key,
  studio_id    text not null references public.studios(id) on delete cascade,
  intencion_id text not null references public.intenciones_pago_clase(id) on delete cascade,
  codigo_hash  text not null check (codigo_hash ~ '^[0-9a-f]{64}$'),
  intentos     smallint not null default 0 check (intentos between 0 and 5),
  caduca_en    timestamptz not null,
  usado_en     timestamptz,
  creado_en    timestamptz not null default now()
);

comment on table public.codigos_pago_clase is
  'Códigos de un solo uso para seguir con un pago de clase ya empezado (sin sesión): una fila por petición, sin el código ni el correo. Solo la escribe el servidor.';

-- El borrado en cascada desde cada una, y el de las viejas.
create index if not exists codigos_pago_clase_por_intencion on public.codigos_pago_clase (intencion_id);
create index if not exists codigos_pago_clase_por_estudio on public.codigos_pago_clase (studio_id);
create index if not exists codigos_pago_clase_por_fecha on public.codigos_pago_clase (creado_en);

-- ── Permisos y RLS ───────────────────────────────────────────────────────────
-- Una tabla nueva nace con `arwdm` para `authenticated` (pg_default_acl): se quita todo.
alter table public.codigos_pago_clase enable row level security;
revoke all on table public.codigos_pago_clase from public, anon, authenticated;
grant all on table public.codigos_pago_clase to service_role;

-- La verificación en dos pasos (20261003102845): la MISMA sentencia que el DO de esa migración.
drop policy if exists exige_doble_factor on public.codigos_pago_clase;
create policy exige_doble_factor on public.codigos_pago_clase as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- ── Comprobación: si algo de lo anterior no ha quedado así, la migración no entra ──
do $$
declare
  t constant regclass := 'public.codigos_pago_clase';
  r text;
begin
  if not (select relrowsecurity from pg_class where oid = t) then
    raise exception 'codigos_pago_clase: RLS sin activar';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, t, 'select, insert, update, delete, truncate, references, trigger') then
      raise exception 'codigos_pago_clase: % conserva permisos', r;
    end if;
  end loop;
  if not has_table_privilege('service_role', t, 'select')
     or not has_table_privilege('service_role', t, 'insert')
     or not has_table_privilege('service_role', t, 'update')
     or not has_table_privilege('service_role', t, 'delete') then
    raise exception 'codigos_pago_clase: service_role sin permisos';
  end if;
end $$;
