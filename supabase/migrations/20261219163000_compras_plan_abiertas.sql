-- ─────────────────────────────────────────────────────────────────────────────
-- Una sola compra VIVA por persona y plan sin clase (19-dic-2026).
--
-- Sin clase concreta (`sesionId`), el checkout embebido no tenía fila donde anclar
-- el cobro: la clave de Stripe llevaba el minuto, y la misma socia en dos
-- dispositivos (o reabriendo en otro minuto) creaba DOS PaymentIntents pagables del
-- mismo bono. Esta fila es el dueño de «la compra abierta», como `pagos_clase`
-- (20261006052737) lo es del pago de una clase: la clave de Stripe es su id, el
-- cobro se ancla en ella y una segunda petición reutiliza ESE cobro. La regla vive
-- en lib/billing/compra-plan-abierta.ts.
--
-- Supresión (RGPD): CONSERVAR. `anonimizar_socio` no la toca: es un ancla técnica
-- (ids, importe, estado y el id del cobro) que cuadra con el recibo fiscal que ya se
-- conserva, seudónima por socio_id; `pagador` es su socio_id o un hash del email,
-- nunca el email. Clasificada en lib/socios/supresion-clasificacion.ts (`documentadaEn`).
--
-- Solo para socias identificadas (su socio_id sale del token): a una invitada se la reconoce
-- solo por el email que escribe, y reutilizar su cobro se lo entregaría a quien lo sepa.
--
-- Solo la escribe y la lee el servidor (service_role). Nadie más la ve: no hay
-- política permisiva para `authenticated`.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.compras_plan_abiertas (
  id                  text primary key,
  studio_id           text not null references public.studios(id) on delete cascade,
  -- `quienPaga(socioId, email)`: su socio_id, o un hash del email de la invitada.
  pagador             text not null,
  socio_id            text references public.socios(id) on delete set null,
  plan_id             text not null,
  codigo_descuento_id text,
  -- El precio tras el código (y el prorrateo), sin la matrícula: si cambia, es otra compra.
  importe_centimos    integer not null check (importe_centimos >= 0),
  -- Las condiciones vigentes al crear el cobro: con otras, el cobro viejo no se reutiliza.
  terminos_hash       text,
  payment_intent_id   text unique,
  estado              text not null default 'ABIERTA' check (estado in ('ABIERTA', 'CERRADA')),
  creado_en           timestamptz not null default now(),
  actualizado_en      timestamptz not null default now()
);

comment on table public.compras_plan_abiertas is
  'La compra de un plan SIN clase desde el checkout embebido: una viva por (estudio, pagador, plan). La clave de Stripe es su id. Solo la escribe el servidor.';

-- Una sola compra VIVA por persona y plan: la segunda petición choca (23505), relee y reutiliza.
create unique index if not exists compras_plan_abiertas_una_viva
  on public.compras_plan_abiertas (studio_id, pagador, plan_id)
  where estado = 'ABIERTA';
-- Lo que recorren el borrado del estudio (cascade) y el de la socia (set null).
create index if not exists compras_plan_abiertas_por_estudio on public.compras_plan_abiertas (studio_id);
create index if not exists compras_plan_abiertas_por_socio on public.compras_plan_abiertas (socio_id) where socio_id is not null;

-- ── Permisos y RLS ───────────────────────────────────────────────────────────
-- Una tabla nueva nace con `arwdm` para `authenticated` (pg_default_acl): se quita todo.
alter table public.compras_plan_abiertas enable row level security;
revoke all on table public.compras_plan_abiertas from public, anon, authenticated;
grant all on table public.compras_plan_abiertas to service_role;

-- La verificación en dos pasos (20261003102845): la MISMA sentencia que el DO de esa migración.
drop policy if exists exige_doble_factor on public.compras_plan_abiertas;
create policy exige_doble_factor on public.compras_plan_abiertas as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
