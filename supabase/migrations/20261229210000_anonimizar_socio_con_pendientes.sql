-- I-125: la supresión y «lo que queda por borrar fuera» se registran en la MISMA transacción.
--
-- Antes la ruta escribía aparte en `supresiones`: antes de la función dejaba una fila de una supresión que aún no
-- existía (y `restaurar_backup` anonimiza a quien tenga fila); después, un corte la dejaba vacía y parecía terminada.
-- Este envoltorio lee los identificadores que `anonimizar_socio` pone a NULL, la llama y anota los pendientes; si
-- algo falla, no queda ni supresión ni fila. La marca sin `ref` solo la quita la ruta al acabar de comprobar Stripe.
--
-- ⚠️ Hay que aplicarla ANTES de desplegar el código que la llama. Añade dos columnas, una tabla y una función. Sin ella, el pago sin ficha se niega.

-- Una lista vacía no prueba nada (las filas anteriores nunca miraron Stripe): la ruta pone esta fecha solo cuando ha
-- terminado de comprobar y no queda nada. Sin ella la solicitud de supresión no se puede dar por resuelta.
alter table public.supresiones add column if not exists terceros_verificados_en timestamptz;
-- Última pasada completa de la ruta, haya quedado algo o no. NULL = nadie ha mirado sus pagos (supresiones anteriores,
-- restauraciones o una pasada a medias).
alter table public.supresiones add column if not exists terceros_revisados_en timestamptz;
-- El correo solo se puede cotejar con las compras sin ficha ANTES de borrarlo. Sin esta fecha (bajas anteriores, o
-- ficha sin correo) no se pudo, y la supresión queda indeterminada si el estudio tiene compras sin ficha.
alter table public.supresiones add column if not exists correo_comprobado_en timestamptz;

-- Planes comprados sin ficha: se anotan ANTES de crear el pago (lib/billing/compra-invitada). Solo la huella del correo.
create table if not exists public.compras_invitada (
  id         uuid primary key,
  studio_id  text not null references public.studios(id) on delete cascade,
  pagador    text not null,
  referencia text,
  recibo_id  text,
  creado_en  timestamptz not null default now(),
  -- Un cobro, una fila. Las que aún no tienen referencia no chocan entre sí.
  unique (studio_id, referencia)
);
alter table public.compras_invitada enable row level security;
revoke all on public.compras_invitada from public, anon, authenticated;
grant select, insert, update, delete on public.compras_invitada to service_role;

-- Verificación en dos pasos del equipo: toda tabla de public con RLS lleva esta política restrictiva.
drop policy if exists exige_doble_factor on public.compras_invitada;
create policy exige_doble_factor on public.compras_invitada as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

create or replace function public.anonimizar_socio_con_pendientes(
  p_studio_id text,
  p_socio_id text,
  p_ejecutada_por uuid default null,
  p_origen text default 'panel'
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_cliente text;
  v_cuenta_acceso uuid;
  v_resultado jsonb;
  v_nuevos jsonb;
  v_email text;
  v_borrado timestamptz;
  v_pagador text;
  v_compras jsonb := '[]'::jsonb;
begin
  -- Candado de la ficha: nadie le cambia el cliente entre leerlo y anonimizar.
  select s.stripe_customer_id, s.auth_user_id, s.email, s.borrado_en into v_cliente, v_cuenta_acceso, v_email, v_borrado
    from public.socios s
   where s.id = p_socio_id and s.studio_id = p_studio_id
     for update;

  -- Compras sin ficha: el pagador es la huella de su correo (`quienPaga`, lib/billing/clave-checkout-embebido.ts).
  -- Solo las de SU correo quedan como pendiente identificado, para revisión a mano; no se borra nada de ellas y las
  -- de otras personas ni se anotan. El correo se lee antes de que la supresión lo borre.
  if nullif(btrim(v_email, E' \t\r\n'), '') is not null then
    v_pagador := 'e' || left(encode(sha256(convert_to(lower(btrim(v_email, E' \t\r\n')), 'UTF8')), 'hex'), 16);
    select coalesce(jsonb_agg(jsonb_build_object(
             'tercero', 'stripe_customer', 'ref', 'compra:' || c.ref, 'cuenta', null,
             'motivo', 'Compra sin ficha hecha con su mismo correo: revísala en Stripe', 'en', now())), '[]'::jsonb)
      into v_compras
      from (
        select coalesce(p.payment_intent_id, p.id) as ref from public.pagos_clase p
         where p.studio_id = p_studio_id and p.socio_id is null and p.pagador = v_pagador
           -- Una abierta con PaymentIntent puede estar ya cobrada: cuenta.
           and p.estado <> 'CANCELADO' and (p.estado <> 'ABIERTO' or p.payment_intent_id is not null)
        union
        select c2.payment_intent_id from public.compras_plan_abiertas c2
         where c2.studio_id = p_studio_id and c2.socio_id is null and c2.pagador = v_pagador
           and c2.payment_intent_id is not null
      ) as c;

    -- Checkout alojado abierto, con su correo y sin PaymentIntent guardado: pudo cobrarse y no hay con qué mirarlo.
    select v_compras || coalesce(jsonb_agg(jsonb_build_object(
             'tercero', 'stripe_customer', 'ref', 'sin-verificar:' || p.id, 'cuenta', null,
             'motivo', 'Compra con su correo que no se puede comprobar en Stripe', 'en', now())), '[]'::jsonb)
      into v_compras
      from public.pagos_clase p
     where p.studio_id = p_studio_id and p.socio_id is null and p.pagador = v_pagador
       and p.estado = 'ABIERTO' and p.payment_intent_id is null and p.referencia_stripe is not null;

    -- Plan sin ficha anotado y sin entregar: pagable o cobrado. Un recibo SIN ficha (retenido para revisar) no es entrega.
    select v_compras || coalesce(jsonb_agg(jsonb_build_object(
             'tercero', 'stripe_customer', 'ref', 'sin-verificar:' || coalesce(ci.referencia, ci.id::text), 'cuenta', null,
             'motivo', 'Compra de plan con su correo sin entregar: revísala en Stripe', 'en', now())), '[]'::jsonb)
      into v_compras
      from public.compras_invitada ci
     where ci.studio_id = p_studio_id and ci.pagador = v_pagador
       and not exists (select 1 from public.recibos r
                        where r.studio_id = p_studio_id and r.id = ci.recibo_id and r.socio_id is not null);
  end if;

  v_resultado := public.anonimizar_socio(p_studio_id, p_socio_id, p_ejecutada_por, p_origen);

  v_nuevos := jsonb_build_array(jsonb_build_object(
    'tercero', 'stripe_customer', 'ref', '', 'cuenta', null,
    'motivo', 'Sin terminar de comprobar sus pagos en Stripe', 'en', now())) || v_compras;
  if v_cliente is not null then
    v_nuevos := v_nuevos || jsonb_build_object(
      'tercero', 'stripe_customer', 'ref', v_cliente, 'cuenta', null, 'motivo', 'Borrado sin terminar', 'en', now());
  end if;
  if v_cuenta_acceso is not null then
    v_nuevos := v_nuevos || jsonb_build_object(
      'tercero', 'cuenta_acceso', 'ref', v_cuenta_acceso::text, 'motivo', 'Borrado sin terminar', 'en', now());
  end if;

  update public.supresiones sp
     set terceros_verificados_en = null,
         terceros_revisados_en = null,
         terceros_pendientes = sp.terceros_pendientes || coalesce((
           select jsonb_agg(n.v)
             from jsonb_array_elements(v_nuevos) as n(v)
            where not exists (
              select 1 from jsonb_array_elements(sp.terceros_pendientes) as p(v)
               where p.v ->> 'tercero' = n.v ->> 'tercero' and p.v ->> 'ref' = n.v ->> 'ref')
         ), '[]'::jsonb)
   where sp.studio_id = p_studio_id and sp.socio_id = p_socio_id;
  -- Sin fila no hay dónde seguirlo: se deshace todo.
  if not found then
    raise exception 'La supresión no ha quedado registrada';
  end if;

  update public.supresiones sp
     set correo_comprobado_en = now()
   where sp.studio_id = p_studio_id and sp.socio_id = p_socio_id and sp.correo_comprobado_en is null
     and v_borrado is null and nullif(btrim(v_email, E' \t\r\n'), '') is not null;

  update public.supresiones sp
     set terceros_pendientes = sp.terceros_pendientes || jsonb_build_array(jsonb_build_object(
           'tercero', 'stripe_customer', 'ref', 'sin-verificar:correo', 'cuenta', null,
           'motivo', 'No se pudo cotejar su correo con las compras sin ficha del estudio', 'en', now()))
   where sp.studio_id = p_studio_id and sp.socio_id = p_socio_id and sp.correo_comprobado_en is null
     and not sp.terceros_pendientes @> '[{"ref": "sin-verificar:correo"}]'::jsonb
     and (exists (select 1 from public.pagos_clase p
                   where p.studio_id = p_studio_id and p.socio_id is null and p.estado <> 'CANCELADO')
       or exists (select 1 from public.compras_plan_abiertas c
                   where c.studio_id = p_studio_id and c.socio_id is null and c.payment_intent_id is not null)
       or exists (select 1 from public.compras_invitada ci
                   where ci.studio_id = p_studio_id
                     and not exists (select 1 from public.recibos r
                                      where r.studio_id = p_studio_id and r.id = ci.recibo_id and r.socio_id is not null)));

  -- Compra sin correo y sin entregar: no se sabe de quién es, así que tampoco que no sea suya.
  update public.supresiones sp
     set terceros_pendientes = sp.terceros_pendientes || jsonb_build_array(jsonb_build_object(
           'tercero', 'stripe_customer', 'ref', 'sin-verificar:sin-correo', 'cuenta', null,
           'motivo', 'Hay compras sin correo y sin entregar que no se pueden atribuir a nadie', 'en', now()))
   where sp.studio_id = p_studio_id and sp.socio_id = p_socio_id
     and not sp.terceros_pendientes @> '[{"ref": "sin-verificar:sin-correo"}]'::jsonb
     and exists (select 1 from public.compras_invitada ci
                  where ci.studio_id = p_studio_id and ci.pagador = 'guest'
                    and not exists (select 1 from public.recibos r
                                     where r.studio_id = p_studio_id and r.id = ci.recibo_id and r.socio_id is not null));

  -- Hay pagos que no dejan anotación (anteriores al registro, tarjeta regalo, cobros de mostrador): en un estudio con
  -- Stripe no se puede acreditar que ninguno sea suyo, venda hoy con ficha o sin ella. Indeterminada.
  update public.supresiones sp
     set terceros_pendientes = sp.terceros_pendientes || jsonb_build_array(jsonb_build_object(
           'tercero', 'stripe_customer', 'ref', 'sin-verificar:historico', 'cuenta', null,
           'motivo', 'Hay pagos del estudio que no se pueden cotejar con ninguna persona', 'en', now()))
   where sp.studio_id = p_studio_id and sp.socio_id = p_socio_id
     and not sp.terceros_pendientes @> '[{"ref": "sin-verificar:historico"}]'::jsonb
     and exists (select 1 from public.studios st
                  where st.id = p_studio_id and coalesce(st.stripe_account_id, st.stripe_account_id_anterior) is not null);

  return v_resultado;
end
$function$;

comment on function public.anonimizar_socio_con_pendientes(text, text, uuid, text) is
  'anonimizar_socio + registro atómico de los terceros por borrar. Solo service_role.';

revoke all on function public.anonimizar_socio_con_pendientes(text, text, uuid, text) from public;
revoke all on function public.anonimizar_socio_con_pendientes(text, text, uuid, text) from anon, authenticated;
grant execute on function public.anonimizar_socio_con_pendientes(text, text, uuid, text) to service_role;

-- Cerrar una solicitud pasa solo por el servidor, que comprueba la supresión. El UPDATE directo se la saltaba.
drop policy if exists solicitudes_derechos_resolver on public.solicitudes_derechos;
revoke update (estado, resuelta_en, resuelta_por, nota) on table public.solicitudes_derechos from authenticated;
