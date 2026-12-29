-- ─────────────────────────────────────────────────────────────────────────────
-- `intenciones_pago_clase`: qué cobro tiene AHORA el derecho a pagar una clase para
-- una persona (29-dic-2026).
--
-- El dueño común de los dos canales de pago —la tarjeta en la propia pantalla (`pi_…`) y
-- la página de Stripe, con Bizum (`cs_…`)—, como `pagos_clase` lo es de los de tarjeta:
--   · una fila por (estudio, clase, identidad), siempre la misma: no hay estados ni
--     historia. `referencia_stripe` es el último cobro que se entregó; cómo está lo
--     dice Stripe, no esta tabla;
--   · `turno` es la sección crítica: mientras una petición decide y crea su cobro, las
--     demás de esa clase y persona esperan. Caduca solo (`turno_en`): una petición que
--     muere no bloquea a nadie más de minuto y medio;
--   · el cobro se ancla con el turno en la mano y ANTES de entregarlo. Sin turno, el
--     cobro recién creado se cancela.
-- Quién empezó cada cobro no se guarda aquí: va en el propio cobro de Stripe.
--
-- No sustituye a `pagos_clase` (matrícula, plaza y desenlace siguen ahí) ni a los
-- recibos, y el webhook no la toca.
--
-- `identidad` es el mismo seudónimo que `pagos_clase.pagador` para quien paga sin
-- cuenta (`quienPaga`: un hash de su correo; con ficha, el del correo de su ficha, o el
-- id de la ficha si no tiene correo), así que las dos puertas de entrada caen en la misma
-- fila. Si su sesión es de otro correo, esa persona ocupa a la vez las dos, con el mismo
-- turno. Ni correo, ni teléfono, ni importes; un seudónimo sigue siendo un dato personal.
--
-- ORDEN: aplicar ANTES de desplegar el código que la usa. Sin ella el código no se cae:
-- mira lo que hay abierto y, si no puede demostrar de quién es, no abre otro cobro.
--
-- REVERSIBLE, sin pérdida de datos de negocio:
--   drop table if exists public.intenciones_pago_clase;
--
-- Supresión (RGPD): CONSERVAR. `anonimizar_socio` no la toca: es el ancla que evita
-- cobrar dos veces, y cada fila se borra sola a los 30 días de su último uso, en todos
-- los estudios, cobren o no (cron diario `conciliar-cobros-vigilancia`).
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.intenciones_pago_clase (
  id                text primary key,
  studio_id         text not null references public.studios(id) on delete cascade,
  sesion_id         text not null,
  identidad         text not null check (identidad <> ''),
  referencia_stripe text check (referencia_stripe ~ '^(pi|cs)_'),
  turno             text,
  turno_en          timestamptz,
  creado_en         timestamptz not null default now(),
  actualizado_en    timestamptz not null default now(),
  constraint intenciones_pago_clase_turno_completo check ((turno is null) = (turno_en is null))
);

comment on table public.intenciones_pago_clase is
  'Qué cobro de Stripe tiene ahora el derecho a pagar una clase para una persona, entre la tarjeta y la página de Stripe: una fila por (estudio, clase, identidad). Solo la escribe el servidor.';

-- El candado: la segunda petición choca (23505), relee y espera su turno.
create unique index if not exists intenciones_pago_clase_una
  on public.intenciones_pago_clase (studio_id, sesion_id, identidad);
-- El borrado de las viejas.
create index if not exists intenciones_pago_clase_por_uso
  on public.intenciones_pago_clase (actualizado_en);

-- ── Permisos y RLS ───────────────────────────────────────────────────────────
-- Una tabla nueva nace con `arwdm` para `authenticated` (pg_default_acl): se quita todo.
alter table public.intenciones_pago_clase enable row level security;
revoke all on table public.intenciones_pago_clase from public, anon, authenticated;
grant all on table public.intenciones_pago_clase to service_role;

-- La verificación en dos pasos (20261003102845): la MISMA sentencia que el DO de esa migración.
drop policy if exists exige_doble_factor on public.intenciones_pago_clase;
create policy exige_doble_factor on public.intenciones_pago_clase as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- ── Comprobación: si algo de lo anterior no ha quedado así, la migración no entra ──
do $$
declare
  t constant regclass := 'public.intenciones_pago_clase';
  r text;
begin
  if not (select relrowsecurity from pg_class where oid = t) then
    raise exception 'intenciones_pago_clase: RLS sin activar';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, t, 'select, insert, update, delete, truncate, references, trigger') then
      raise exception 'intenciones_pago_clase: % conserva permisos', r;
    end if;
  end loop;
  if not has_table_privilege('service_role', t, 'select')
     or not has_table_privilege('service_role', t, 'insert')
     or not has_table_privilege('service_role', t, 'update')
     or not has_table_privilege('service_role', t, 'delete') then
    raise exception 'intenciones_pago_clase: service_role sin permisos';
  end if;
end $$;
