-- Campañas: reserva atómica del envío ANTES de llamar al proveedor.
--
-- Problema: `campana_envios` solo se escribía DESPUÉS del envío. Si el proveedor aceptaba el mensaje y el proceso moría
-- (o hacía timeout) antes de anotarlo, el reintento reenviaba. En WhatsApp (Meta no admite clave de idempotencia) eso es
-- un mensaje duplicado a la clienta y un coste de conversación innecesario.
--
-- Diseño (la fila de `campana_envios` es la reserva):
--   RESERVADO  alguien (un `reserva_token`) va a llamar, o está llamando, al proveedor. Solo UNO puede tenerla.
--   ENVIADO    el proveedor aceptó (`provider_id` = wamid / id de Resend).
--   FALLIDO    el proveedor NO aceptó. `clase_fallo`: DEFINITIVO (no se reintenta) o RECUPERABLE (se reintenta, con tope).
--   INCIERTO   puede que el proveedor haya aceptado (timeout, caída tras reservar, 5xx). NO se reenvía automáticamente;
--              se concilia con el webhook de Meta (`conciliar_envio_campana_whatsapp`) o queda para revisión.
--   OMITIDO    no se intentó (sin consentimiento, ficha borrada, sin teléfono…).
--
-- Compatibilidad: las filas existentes siguen siendo válidas (ENVIADO se respeta; un FALLIDO antiguo sin `clase_fallo`
-- se reintenta solo en EMAIL, donde Resend deduplica con la clave de idempotencia, y NO en WhatsApp). Solo servidor:
-- las funciones no se conceden a anon ni authenticated.
--
-- Aplicada en producción el 2026-12-20 con autorización expresa (versión registrada 20261220192943).

-- Si la tabla está ocupada, falla rápido en vez de bloquear lecturas y escrituras de producción (se reintenta después).
set local lock_timeout = '5s';

alter table public.campana_envios
  add column if not exists clase_fallo text,
  add column if not exists intentos integer not null default 0,
  add column if not exists reservado_en timestamptz,
  add column if not exists reserva_token text,
  add column if not exists entrega text,
  add column if not exists entrega_en timestamptz,
  add column if not exists actualizado_en timestamptz not null default now();

-- El CHECK de `estado` nació inline (nombre generado): se localiza por su contenido y se sustituye.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.campana_envios'::regclass and contype = 'c'
       and conkey = array[(select attnum from pg_attribute where attrelid = 'public.campana_envios'::regclass and attname = 'estado')]
  loop
    execute format('alter table public.campana_envios drop constraint %I', c);
  end loop;
end $$;

alter table public.campana_envios
  add constraint campana_envios_estado_check
  check (estado in ('RESERVADO', 'ENVIADO', 'FALLIDO', 'INCIERTO', 'OMITIDO')) not valid;
alter table public.campana_envios validate constraint campana_envios_estado_check;
alter table public.campana_envios drop constraint if exists campana_envios_clase_fallo_check;
alter table public.campana_envios
  add constraint campana_envios_clase_fallo_check
  check (clase_fallo is null or clase_fallo in ('DEFINITIVO', 'RECUPERABLE', 'INCIERTO')) not valid;
alter table public.campana_envios drop constraint if exists campana_envios_entrega_check;
alter table public.campana_envios
  add constraint campana_envios_entrega_check
  check (entrega is null or entrega in ('sent', 'delivered', 'read', 'failed')) not valid;

create index if not exists campana_envios_pendientes_idx
  on public.campana_envios (reservado_en) where estado in ('RESERVADO', 'INCIERTO');

-- ─────────────────────────────────────────────────────────────────────────────
-- Reservar. Devuelve qué debe hacer quien llama:
--   RESERVADO  → es TUYA: llama al proveedor y registra el resultado con tu token.
--   YA_ENVIADO → ya salió; no hagas nada.
--   EN_CURSO   → otra ejecución la tiene reservada hace poco; no envíes (el barrido de bloqueados la resolverá).
--   INCIERTO   → puede haber salido; no reenvíes.
--   DEFINITIVO → falló de forma definitiva; no reintentes.
--   AGOTADO    → fallos recuperables sin quedar intentos.
-- Es atómica: INSERT … ON CONFLICT DO NOTHING + FOR UPDATE, así que dos ejecuciones concurrentes nunca la ganan a la vez.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.reservar_envio_campana(
  p_campana_id text,
  p_studio_id text,
  p_socio_id text,
  p_canal text,
  p_token text,
  p_max_intentos integer default 3,
  p_caduca_minutos integer default 10
) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_filas integer;
  v_estado text;
  v_clase text;
  v_intentos integer;
  v_reservado timestamptz;
  v_canal text;
  v_retomar boolean := false;
begin
  if p_canal not in ('EMAIL', 'WHATSAPP') then
    raise exception 'reservar_envio_campana: canal no válido (%)', p_canal using errcode = '22023';
  end if;
  if coalesce(p_token, '') = '' then
    raise exception 'reservar_envio_campana: falta el token' using errcode = '22023';
  end if;

  -- Aislamiento: la campaña y la socia tienen que ser del estudio indicado (las FK son independientes).
  if not exists (select 1 from public.campanas where id = p_campana_id and studio_id = p_studio_id)
     or not exists (select 1 from public.socios where id = p_socio_id and studio_id = p_studio_id) then
    raise exception 'reservar_envio_campana: la campaña o la socia no pertenecen al estudio' using errcode = '22023';
  end if;

  insert into public.campana_envios (campana_id, studio_id, socio_id, canal, estado, intentos, reservado_en, reserva_token, actualizado_en)
  values (p_campana_id, p_studio_id, p_socio_id, p_canal, 'RESERVADO', 1, now(), p_token, now())
  on conflict (campana_id, socio_id) do nothing;
  get diagnostics v_filas = row_count;
  if v_filas = 1 then return 'RESERVADO'; end if;

  select estado, clase_fallo, intentos, reservado_en, canal
    into v_estado, v_clase, v_intentos, v_reservado, v_canal
    from public.campana_envios
   where campana_id = p_campana_id and socio_id = p_socio_id and studio_id = p_studio_id
   for update;
  if not found then
    raise exception 'reservar_envio_campana: la fila existe con otro estudio' using errcode = '22023';
  end if;

  if v_estado = 'ENVIADO' then return 'YA_ENVIADO'; end if;

  if v_estado = 'RESERVADO' then
    -- EMAIL: Resend deduplica 24 h con la clave `campana-<id>-<socia>`, así que una reserva de más de 1 minuto
    -- (proceso caído tras reservar) se retoma sin riesgo de duplicado, hasta el tope de intentos.
    if v_canal = 'EMAIL' and v_intentos < p_max_intentos
       and v_reservado is not null and v_reservado <= now() - interval '1 minute'
       and v_reservado > now() - interval '23 hours' then
      v_retomar := true;
    elsif v_reservado is not null and v_reservado > now() - make_interval(mins => p_caduca_minutos) then
      return 'EN_CURSO';
    else
      -- Reserva abandonada (el proceso murió con ella): pudo haber llamado al proveedor → INCIERTO, nunca se reenvía sola.
      update public.campana_envios
         set estado = 'INCIERTO', clase_fallo = 'INCIERTO', actualizado_en = now(),
             detalle = 'La ejecución se interrumpió con el envío reservado: puede haber salido, no se reenvía automáticamente'
       where campana_id = p_campana_id and socio_id = p_socio_id;
      return 'INCIERTO';
    end if;
  end if;

  if v_estado = 'INCIERTO' then
    -- EMAIL: Resend deduplica 24 h con la clave `campana-<id>-<socia>`, así que reintentar dentro de esa ventana no duplica.
    if v_canal = 'EMAIL' and v_reservado is not null and v_reservado > now() - interval '23 hours' and v_intentos < p_max_intentos then
      v_retomar := true;
    else
      return 'INCIERTO';
    end if;
  elsif v_estado = 'FALLIDO' then
    if v_clase = 'DEFINITIVO' then return 'DEFINITIVO'; end if;
    if v_clase = 'RECUPERABLE' or (v_clase is null and v_canal = 'EMAIL') then
      if v_intentos >= p_max_intentos then return 'AGOTADO'; end if;
      v_retomar := true;
    else
      -- FALLIDO antiguo de WhatsApp (sin clasificar): no se sabe si Meta lo aceptó → no se reenvía.
      return 'DEFINITIVO';
    end if;
  elsif v_estado = 'OMITIDO' then
    v_retomar := true; -- quien llama ya comprobó consentimiento y ficha ahora
  end if;

  if v_retomar then
    update public.campana_envios
       set estado = 'RESERVADO', clase_fallo = null, intentos = intentos + 1,
           reservado_en = now(), reserva_token = p_token, actualizado_en = now()
     where campana_id = p_campana_id and socio_id = p_socio_id;
    return 'RESERVADO';
  end if;
  return 'EN_CURSO';
end;
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Registrar el resultado de la llamada. Solo lo escribe quien tiene la reserva (mismo token); un ENVIADO confirmado
-- gana a un INCIERTO (la reserva caducó mientras el proveedor contestaba), nunca al revés.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.registrar_resultado_envio_campana(
  p_campana_id text,
  p_socio_id text,
  p_token text,
  p_estado text,
  p_clase_fallo text default null,
  p_provider_id text default null,
  p_detalle text default null
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_filas integer;
begin
  if p_estado not in ('ENVIADO', 'FALLIDO', 'INCIERTO') then
    raise exception 'registrar_resultado_envio_campana: estado no válido (%)', p_estado using errcode = '22023';
  end if;

  if (p_estado = 'FALLIDO' and coalesce(p_clase_fallo, '') not in ('DEFINITIVO', 'RECUPERABLE'))
     or (p_estado = 'INCIERTO' and coalesce(p_clase_fallo, '') <> 'INCIERTO') then
    raise exception 'registrar_resultado_envio_campana: clase de fallo incoherente (%/%)', p_estado, p_clase_fallo using errcode = '22023';
  end if;

  update public.campana_envios
     set estado = p_estado,
         clase_fallo = case when p_estado = 'ENVIADO' then null else p_clase_fallo end,
         provider_id = coalesce(p_provider_id, provider_id),
         detalle = case when p_estado = 'ENVIADO' then null else p_detalle end,
         actualizado_en = now()
   where campana_id = p_campana_id and socio_id = p_socio_id
     and reserva_token = p_token and estado = 'RESERVADO';
  get diagnostics v_filas = row_count;
  if v_filas = 1 then return true; end if;

  if p_estado = 'ENVIADO' then
    update public.campana_envios
       set estado = 'ENVIADO', clase_fallo = null, provider_id = coalesce(p_provider_id, provider_id),
           detalle = null, actualizado_en = now()
     where campana_id = p_campana_id and socio_id = p_socio_id
       and reserva_token = p_token and estado = 'INCIERTO';
    get diagnostics v_filas = row_count;
    return v_filas = 1;
  end if;
  return false;
end;
$function$;

-- Omitidas: no se intentó. Solo actualiza otra OMITIDO: nunca pisa una fila con rastro de intento (RESERVADO, ENVIADO,
-- INCIERTO, FALLIDO; un FALLIDO antiguo de WhatsApp pudo haber salido y no debe volverse reservable).
create or replace function public.anotar_omitidas_campana(p_filas jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_filas integer;
begin
  insert into public.campana_envios (campana_id, studio_id, socio_id, canal, estado, detalle, actualizado_en)
  select distinct on (f->>'campana_id', f->>'socio_id')
         f->>'campana_id', f->>'studio_id', f->>'socio_id', f->>'canal', 'OMITIDO', f->>'detalle', now()
    from jsonb_array_elements(p_filas) f
    join public.socios so on so.id = f->>'socio_id' and so.studio_id = f->>'studio_id'
    join public.campanas ca on ca.id = f->>'campana_id' and ca.studio_id = f->>'studio_id'
  on conflict (campana_id, socio_id) do update
     set estado = 'OMITIDO', clase_fallo = null, detalle = excluded.detalle, actualizado_en = now()
   where public.campana_envios.estado = 'OMITIDO';
  get diagnostics v_filas = row_count;
  return v_filas;
end;
$function$;

-- Nueva ejecución de envío de una campaña (p. ej. la propietaria reenvía tras arreglar Resend o Meta): los FALLIDO
-- RECUPERABLE vuelven a tener intentos. Es seguro: RECUPERABLE significa que el proveedor RECHAZÓ el envío con certeza,
-- así que volver a intentarlo nunca duplica. NO toca INCIERTO ni RESERVADO (esas pudieron salir).
create or replace function public.reiniciar_intentos_campana(p_campana_id text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_filas integer;
begin
  update public.campana_envios
     set intentos = 0, actualizado_en = now()
   where campana_id = p_campana_id and estado = 'FALLIDO' and clase_fallo = 'RECUPERABLE' and intentos > 0;
  get diagnostics v_filas = row_count;
  return v_filas;
end;
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Recuperación de envíos bloqueados: una reserva más vieja que `p_minutos` sin resultado pasa a INCIERTO. NUNCA se
-- reenvía sola. Idempotente; la llama pg_cron cada 10 minutos y también el cierre de cada campaña.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.recuperar_envios_campana_bloqueados(
  p_campana_id text default null,
  p_minutos integer default 10
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_filas integer;
begin
  update public.campana_envios
     set estado = 'INCIERTO', clase_fallo = 'INCIERTO', actualizado_en = now(),
         detalle = 'La ejecución se interrumpió con el envío reservado: puede haber salido, no se reenvía automáticamente'
   where estado = 'RESERVADO'
     and reservado_en < now() - make_interval(mins => p_minutos)
     and (p_campana_id is null or campana_id = p_campana_id);
  get diagnostics v_filas = row_count;
  return v_filas;
end;
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Conciliación con el webhook de Meta (statuses). Meta no deja enviar una referencia propia, así que:
--  1) si el wamid ya consta (`provider_id`) → solo se anota la entrega (sent/delivered/read/failed);
--  2) si no, y el aviso es `sent`, y hay UNA ÚNICA fila INCIERTO de WhatsApp del estudio cuya socia tiene ese teléfono (últimos 9
--     dígitos) reservada poco antes del aviso → Meta SÍ aceptó el mensaje: pasa a ENVIADO. Con 0 o varias coincidencias no
--     se toca nada. Nunca toca una fila RESERVADO (llamada en curso) ni usa `delivered`/`read`/`failed` de un wamid desconocido.
--  Riesgo residual: un `sent` de OTRO mensaje al mismo número dentro de la ventana marcaría ENVIADO un INCIERTO que no
--  salió (se pierde ese mensaje, nunca se duplica). `campanas.ts` guarda el wamid de cada envío aceptado, así que esta
--  heurística solo se usa en los inciertos (timeout / proceso caído).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.conciliar_envio_campana_whatsapp(
  p_studio_id text,
  p_destino text,
  p_wamid text,
  p_estado text,
  p_ts timestamptz
) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_filas integer;
  v_id uuid;
  v_n integer;
  v_dest text := right(regexp_replace(coalesce(p_destino, ''), '\D', '', 'g'), 9);
begin
  if p_estado not in ('sent', 'delivered', 'read', 'failed') or coalesce(p_wamid, '') = '' then
    return 'IGNORADO';
  end if;

  update public.campana_envios
     set entrega = p_estado, entrega_en = p_ts, actualizado_en = now()
   where studio_id = p_studio_id and provider_id = p_wamid and canal = 'WHATSAPP'
     and (entrega is null
          or (entrega = 'sent' and p_estado in ('delivered', 'read', 'failed'))
          or (entrega = 'delivered' and p_estado in ('read', 'failed')));
  get diagnostics v_filas = row_count;
  if v_filas > 0 then return 'ACTUALIZADO'; end if;
  if exists (select 1 from public.campana_envios where studio_id = p_studio_id and provider_id = p_wamid) then
    return 'ACTUALIZADO';
  end if;

  -- Solo `sent` de un wamid desconocido puede resolver un INCIERTO: `delivered`/`read`/`failed` pueden ser de otros mensajes
  -- (recordatorios, chat de reservas) al mismo número.
  if p_estado <> 'sent' or length(v_dest) < 9 then return 'SIN_COINCIDENCIA'; end if;

  select count(*), min(e.id::text)::uuid into v_n, v_id
    from public.campana_envios e
    join public.socios s on s.id = e.socio_id and s.studio_id = e.studio_id
   where e.studio_id = p_studio_id and e.canal = 'WHATSAPP'
     and e.estado = 'INCIERTO'
     and e.reservado_en between p_ts - interval '30 minutes' and p_ts + interval '5 seconds'
     and right(regexp_replace(coalesce(s.telefono, ''), '\D', '', 'g'), 9) = v_dest;
  if v_n = 0 then return 'SIN_COINCIDENCIA'; end if;
  if v_n > 1 then return 'AMBIGUO'; end if;

  update public.campana_envios
     set estado = 'ENVIADO', clase_fallo = null,
         provider_id = p_wamid, entrega = p_estado, entrega_en = p_ts, actualizado_en = now(),
         detalle = 'Conciliado por el webhook de Meta: el envío sí había salido'
   where id = v_id and estado = 'INCIERTO';
  get diagnostics v_filas = row_count;
  if v_filas = 0 then return 'SIN_COINCIDENCIA'; end if;
  return 'CONCILIADO';
end;
$function$;

revoke all on function public.reservar_envio_campana(text, text, text, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.registrar_resultado_envio_campana(text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.anotar_omitidas_campana(jsonb) from public, anon, authenticated;
revoke all on function public.recuperar_envios_campana_bloqueados(text, integer) from public, anon, authenticated;
revoke all on function public.conciliar_envio_campana_whatsapp(text, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.reiniciar_intentos_campana(text) from public, anon, authenticated;
grant execute on function public.reiniciar_intentos_campana(text) to service_role;
grant execute on function public.reservar_envio_campana(text, text, text, text, text, integer, integer) to service_role;
grant execute on function public.registrar_resultado_envio_campana(text, text, text, text, text, text, text) to service_role;
grant execute on function public.anotar_omitidas_campana(jsonb) to service_role;
grant execute on function public.recuperar_envios_campana_bloqueados(text, integer) to service_role;
grant execute on function public.conciliar_envio_campana_whatsapp(text, text, text, text, timestamptz) to service_role;

-- SQL directo, sin Vercel ni Inngest (el suelo de tics de Inngest es fijo): cada 10 minutos.
select cron.schedule('campana-envios-recuperar', '*/10 * * * *', $$select public.recuperar_envios_campana_bloqueados()$$)
 where not exists (select 1 from cron.job where jobname = 'campana-envios-recuperar');
