-- I-125: la supresión y «lo que queda por borrar fuera» se registran en la MISMA transacción.
--
-- Antes la ruta escribía aparte en `supresiones`: antes de la función dejaba una fila de una supresión que aún no
-- existía (y `restaurar_backup` anonimiza a quien tenga fila); después, un corte la dejaba vacía y parecía terminada.
-- Este envoltorio lee los identificadores que `anonimizar_socio` pone a NULL, la llama y anota los pendientes; si
-- algo falla, no queda ni supresión ni fila. La marca sin `ref` solo la quita la ruta al acabar de comprobar Stripe.
--
-- ⚠️ Hay que aplicarla ANTES de desplegar el código que la llama. Añade una columna y una función.

-- Una lista vacía no prueba nada (las filas anteriores nunca miraron Stripe): la ruta pone esta fecha solo cuando ha
-- terminado de comprobar y no queda nada. Sin ella la solicitud de supresión no se puede dar por resuelta.
alter table public.supresiones add column if not exists terceros_verificados_en timestamptz;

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
begin
  -- Candado de la ficha: nadie le cambia el cliente entre leerlo y anonimizar.
  select s.stripe_customer_id, s.auth_user_id into v_cliente, v_cuenta_acceso
    from public.socios s
   where s.id = p_socio_id and s.studio_id = p_studio_id
     for update;

  v_resultado := public.anonimizar_socio(p_studio_id, p_socio_id, p_ejecutada_por, p_origen);

  v_nuevos := jsonb_build_array(jsonb_build_object(
    'tercero', 'stripe_customer', 'ref', '', 'cuenta', null,
    'motivo', 'Sin terminar de comprobar sus pagos en Stripe', 'en', now()));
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

  return v_resultado;
end
$function$;

comment on function public.anonimizar_socio_con_pendientes(text, text, uuid, text) is
  'anonimizar_socio + registro atómico de los terceros por borrar. Solo service_role.';

revoke all on function public.anonimizar_socio_con_pendientes(text, text, uuid, text) from public;
revoke all on function public.anonimizar_socio_con_pendientes(text, text, uuid, text) from anon, authenticated;
grant execute on function public.anonimizar_socio_con_pendientes(text, text, uuid, text) to service_role;
