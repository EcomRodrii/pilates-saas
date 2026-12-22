-- Cancelar una clase FUTURA que ya tiene asistencias registradas: corregirlas, no bloquear.
--
-- Una reserva puede estar ASISTIDA o NO_ASISTIO antes de que la clase empiece (check-in anticipado por QR o kiosco,
-- «Ha venido» o «No vino» marcado a mano). `cancelar_reservas_de_sesion` solo toma CONFIRMADA, LISTA_ESPERA y
-- PENDIENTE_APROBACION, así que esas filas se quedaban dentro de una clase cancelada: contaban en informes, en el
-- rendimiento de la instructora y en el historial de la alumna, y su bono no volvía.
--
-- Decisión de producto (Marcos, 22-dic-2026): no se bloquea la cancelación. El estudio confirma y el sistema corrige.
--
-- Esta función es un PASO APARTE, que se llama después de `cancelar_reservas_de_sesion` (y de nuevo al reanudar una
-- cancelación cortada). No toca esa función a propósito: la comparten el cierre del centro, las sustituciones y el cron
-- del mínimo de asistentes, y no deben empezar a reescribir asistencias por sorpresa.
--
-- Qué hace, por cada reserva ASISTIDA o NO_ASISTIO de una clase cancelada que aún no ha empezado:
--  1. Pasa la reserva a CANCELADA (la fila, el check-in y los eventos de `reservas_eventos` se conservan; la marca de origen de
--     la asistencia sí se limpia, como en cualquier corrección). Los disparadores existentes hacen el resto: retiran los
--     créditos de asistencia de la alumna (con su reversión registrada; los premios de referido/logros no se tocan)
--     (`reservas_retirar_creditos_asistencia`) y pasan a OMITIDA_REVERTIDA las penalizaciones de no-show que aún no
--     se habían cobrado ni convertido en recibo (`trg_penalizacion_no_show`).
--  2. Libera sus derechos con `liberar_derecho` (bono exacto, una sola vez, y recuperación usada), con la MISMA política
--     del estudio que las reservas confirmadas (`cancelacion_clase_devuelve_bono`).
--  3. Penalización de no-show YA con recibo (RECIBO_CREADO o FALLIDA). Aquí hay dinero de por medio, así que el resultado
--     es uno de cuatro y NUNCA se devuelve dinero solo:
--       · ANULADA            nada que cobrar: sin recibo, o recibo sin ningún rastro de cobro. Solo se ANULA el recibo si quien
--                            cancela puede mover dinero (`p_puede_mover_dinero`, lo decide el servidor con el rol de la sesión);
--                            si no, el recibo se deja y la penalización se señala (ver EN_CURSO_REVISAR).
--       · COBRADA_REVISAR    hay dinero cobrado, reembolsado o en disputa (recibo COBRADO, importe devuelto, reembolso, devolución,
--                            entrega aplicada, conciliado, SumUp, disputa): no se toca; una persona lo reembolsa o lo decide.
--       · EN_CURSO_REVISAR   cobro en marcha (Checkout, PaymentIntent, tarjeta guardada, datáfono, remesa SEPA enviada o pedida),
--                            o cobro previo no vigente (un adeudo devuelto por el banco conserva su fecha de cobro), o factura,
--                            o quien cancela no mueve dinero: no se anula; solo se DESARMA el reintento automático (el dunning ya
--                            no lo cobra) cuando es seguro hacerlo, y una persona con permiso de dinero decide.
--     Una penalización ya COBRADA no se devuelve sola (COBRADA_REVISAR).
--  3b. Además repasa las penalizaciones con recibo de reservas que NO eran asistencias (una CONFIRMADA con una penalización
--     previa): devuelve una fila `estado_previo = 'SOLO_PENALIZACION'` con la misma regla, para que su recibo no siga cobrable.
--  4. Si una reserva concreta falla, se deshace solo ella (devuelve NO_CORREGIDA) y las demás se corrigen.
--
-- Devuelve una fila por reserva corregida con el estado previo, el resultado del bono y de la penalización, para que el
-- servidor avise a la alumna, avise al estudio de lo que necesita revisión humana y deje constancia de quién lo hizo.
--
-- Concurrencia: toma las reservas `for update` por id (el mismo orden que `cancelar_reservas_de_sesion`), después el recibo y
-- por último la penalización (el orden de los webhooks y del cobro: recibo antes que penalización; en una penalización
-- PENDIENTE_APROBACION el disparador bloquea la penalización antes que el recibo, sin que se haya visto un orden inverso). Un check-in o un «No vino» que
-- llegue durante la corrección es un UPDATE con compare-and-set sobre el estado: espera el candado de la reserva y, al
-- reevaluar, ya no la encuentra. Un cobro automático en carrera tampoco cuela: su reserva exige el recibo PENDIENTE con
-- `proximo_reintento` y ese UPDATE espera al candado del recibo; al soltarlo ya está ANULADO o desarmado.
-- Idempotente: una segunda llamada no encuentra filas ASISTIDA ni NO_ASISTIO y no devuelve nada.
--
-- Clase ya empezada: no hace nada. Una clase dada es historia (asistencias, liquidaciones, derechos) y esta función
-- no la reescribe.
--
-- Reversión: drop function public.corregir_asistencias_de_sesion_cancelada(text, text, boolean);
-- (no deshace nada ya escrito; solo deja de existir el paso).

-- ── Resolver la penalización de no-show de UNA reserva de una clase cancelada ────────────────────────────────────────────────
-- Un solo sitio para la regla de dinero: la usan el bucle de asistencias y el repaso de penalizaciones de reservas que no eran
-- asistencias. Devuelve ANULADA | COBRADA_REVISAR | EN_CURSO_REVISAR | null. Nunca devuelve dinero. Toma el recibo `for update`
-- y después la penalización (el orden de los webhooks y del cobro).
create or replace function public._resolver_penalizacion_no_show(p_studio_id text, p_pen_id text, p_puede_mover_dinero boolean)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_res text := null;
  v_pen record;
  v_recibo_anulado text;
  v_rb public.recibos%rowtype;
  v_dinero boolean;
  v_previo boolean;
  v_marcas boolean;
  v_factura boolean;
begin
  p_puede_mover_dinero := coalesce(p_puede_mover_dinero, false);
  select pe.id as id, pe.estado as estado, pe.recibo_id as recibo_id into v_pen
    from public.penalizaciones as pe
   where pe.id = p_pen_id and pe.studio_id = p_studio_id and pe.tipo = 'NO_SHOW';
  if not found then
    return null;
  end if;
  v_rb := null;
  if v_pen.recibo_id is not null then
    select * into v_rb from public.recibos as rb
     where rb.id = v_pen.recibo_id and rb.studio_id = p_studio_id
     for update;
  end if;
  select pu.estado into v_pen.estado from public.penalizaciones as pu where pu.id = v_pen.id for update;

  -- OMITIDA_REVERTIDA también se mira: en modo manual la penalización puede tener ya su recibo mientras espera aprobación,
  -- y el disparador la revierte sin tocarlo; ese recibo puede estar ya cobrado o con un cobro en marcha.
  if v_pen.estado in ('RECIBO_CREADO', 'FALLIDA', 'OMITIDA_REVERTIDA') then
    if v_pen.recibo_id is null or v_rb.id is null then
      v_res := 'ANULADA'; -- sin recibo (o ya inexistente): nada que cobrar
    else
      -- Dinero cobrado, devuelto o en disputa: lo decide una persona. Las mismas señales que `eliminar_recibo`, más la
      -- devolución confirmada, el reembolso pedido, SumUp y la disputa.
      v_dinero := v_rb.estado = 'COBRADO' or coalesce(v_rb.importe_devuelto, 0) > 0
                  or v_rb.reembolso_stripe_id is not null or v_rb.reembolso_solicitado_en is not null
                  or v_rb.fecha_devolucion is not null or coalesce(v_rb.entrega_aplicada, false)
                  or v_rb.conciliado_en is not null or v_rb.sumup_transaction_id is not null
                  or v_rb.disputa_estado is not null
                  or exists (select 1 from public.devoluciones as d where d.recibo_id = v_rb.id);
      -- Un adeudo SEPA devuelto por el banco vuelve a PENDIENTE o FALLIDO conservando su fecha de cobro: no hay dinero
      -- ahora, pero tampoco es un recibo limpio (se puede volver a pasar por el banco).
      v_previo := v_rb.fecha_cobro is not null or v_rb.cobrado_en is not null;
      -- Cobro en marcha: Checkout o PaymentIntent abiertos, cobro de mostrador, tarjeta o domiciliación guardada en vuelo,
      -- remesa enviada o pedida al banco. Un PaymentIntent de un FALLIDO ya no puede completarse.
      v_marcas := v_rb.checkout_session_id is not null or v_rb.cobro_mostrador_checkout_session_id is not null
                  or v_rb.cobro_mostrador_pi is not null or v_rb.cobro_off_session_clave is not null
                  or v_rb.enviado_al_banco_en is not null or v_rb.cargo_pedido_para is not null
                  or v_rb.estado in ('EN_CURSO', 'DEVUELTO')
                  or (v_rb.stripe_payment_intent_id is not null and v_rb.estado not in ('FALLIDO', 'ANULADO'));
      v_factura := exists (select 1 from public.facturas as f where f.recibo_id = v_rb.id);

      if v_dinero then
        v_res := 'COBRADA_REVISAR';
      elsif v_rb.estado = 'ANULADO' and not v_previo and not v_marcas and not v_factura then
        v_res := 'ANULADA'; -- ya estaba anulado: solo se cierra la penalización, el recibo no se toca
      elsif not v_previo and not v_marcas and not v_factura
            and v_rb.estado in ('PENDIENTE', 'FALLIDO') and p_puede_mover_dinero then
        -- Anular un recibo es mover dinero: solo con el permiso de quien cancela (decide el servidor con su rol).
        update public.recibos as rb
           set estado = 'ANULADO', anulado_en = now(), proximo_reintento = null
         where rb.id = v_rb.id and rb.estado in ('PENDIENTE', 'FALLIDO')
        returning rb.id into v_recibo_anulado;
        if v_recibo_anulado is not null then v_res := 'ANULADA'; end if;
      end if;
      if v_res is null then
        -- No se anula (cobro en marcha, cobro previo, factura o sin permiso de dinero): el recibo se CONSERVA con su rastro y se
        -- marca «sin reintentos» (`tras_cancelar_cuota`, la marca que ya respetan el cobro automático, el disparador de
        -- reintentos y la remesa). Se desarma el reintento programado. Un cobro ya reservado o abierto (Checkout, tarjeta
        -- guardada, datáfono) sigue su curso: lo cierra su propio webhook o el conciliador, y una persona decide.
        update public.recibos as rb
           set tras_cancelar_cuota = coalesce(rb.tras_cancelar_cuota, 'SIN_REINTENTOS'),
               proximo_reintento = case when rb.estado = 'PENDIENTE' and rb.cobro_mostrador_pi is null and rb.cobro_off_session_clave is null
                                    then null else rb.proximo_reintento end
         where rb.id = v_rb.id and rb.estado in ('PENDIENTE', 'FALLIDO', 'EN_CURSO');
        v_res := 'EN_CURSO_REVISAR';
      end if;
    end if;
    if v_res = 'ANULADA' then
      update public.penalizaciones as pu
         set estado = 'OMITIDA_REVERTIDA', procesada_en = now()
       where pu.id = v_pen.id and pu.estado in ('RECIBO_CREADO', 'FALLIDA', 'OMITIDA_REVERTIDA');
    end if;
  elsif v_pen.estado = 'COBRADA' then
    v_res := 'COBRADA_REVISAR';
  end if;
  -- Toda salida «a revisar» deja el recibo marcado «sin reintentos»: un adeudo aprobado a mano que luego falla, o un cobro que
  -- el banco devuelve, no puede volver a quedar armado para el dunning de una clase cancelada. No toca estado, importe ni dinero.
  if v_res in ('COBRADA_REVISAR', 'EN_CURSO_REVISAR') and v_pen.recibo_id is not null then
    update public.recibos as rb
       set tras_cancelar_cuota = coalesce(rb.tras_cancelar_cuota, 'SIN_REINTENTOS')
     where rb.id = v_pen.recibo_id and rb.studio_id = p_studio_id and rb.estado <> 'ANULADO';
  end if;
  return v_res;
end;
$function$;

revoke all on function public._resolver_penalizacion_no_show(text, text, boolean) from public, anon, authenticated;


create or replace function public.corregir_asistencias_de_sesion_cancelada(
  p_studio_id text, p_sesion_id text, p_puede_mover_dinero boolean
)
returns table(reserva_id text, socio_id text, estado_previo text, bono text, recuperacion_restituida boolean, penalizacion text)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_cancelada boolean;
  v_inicio timestamptz;
  v_r record;
  v_lib jsonb;
  v_pen_id text;
  v_hechas text[] := '{}';
begin
  if not public.es_llamada_servicio() and p_studio_id is distinct from public.current_studio_id() then
    raise exception 'STUDIO_MISMATCH';
  end if;
  if not public.es_llamada_servicio() and not public.puede_gestionar_calendario() then
    raise exception 'NO_AUTORIZADO';
  end if;
  -- Sin el dato no se anula nada: fallar cerrado (un NULL no es «sí»).
  p_puede_mover_dinero := coalesce(p_puede_mover_dinero, false);

  -- La clase se lee SIN bloquearla, a propósito: ya está cancelada y confirmada (la cancelación la reclama antes) y el
  -- disparador de #3268 impide que entre en ella ninguna reserva activa. Bloquearla aquí invertiría el orden de locks
  -- de «Quitar No vino» (que tiene la reserva y toma la clase `for share` en su disparador) y daría un interbloqueo.
  select ss.cancelada, ss.inicio into v_cancelada, v_inicio
    from public.sesiones as ss
   where ss.id = p_sesion_id and ss.studio_id = p_studio_id;
  if not found then
    raise exception 'SESION_NO_ENCONTRADA';
  end if;
  if v_cancelada is distinct from true then
    raise exception 'SESION_NO_CANCELADA';
  end if;
  -- Clase ya empezada: historia, no se toca.
  if v_inicio <= now() then
    return;
  end if;

  for v_r in
    select r.id as id, r.socio_id as socio_id, r.estado as estado
      from public.reservas as r
     where r.sesion_id = p_sesion_id and r.studio_id = p_studio_id
       and r.estado in ('ASISTIDA', 'NO_ASISTIO')
     order by r.id
     for update
  loop
    -- Cada reserva en su propio punto de guardado: si UNA falla (un derecho que no se puede liberar, un candado…), se deshace solo
    -- esa, queda como estaba y se devuelve como NO_CORREGIDA; las demás avanzan y no quedan bloqueadas por una reserva rara.
    begin
    -- Los disparadores de la fila (créditos de asistencia, penalizaciones sin cobrar) corren con este UPDATE.
    update public.reservas as rs
       set estado = 'CANCELADA', posicion_espera = null
     where rs.id = v_r.id;

    reserva_id := v_r.id;
    socio_id := v_r.socio_id;
    estado_previo := v_r.estado;
    penalizacion := null;
    recuperacion_restituida := false;

    v_lib := public.liberar_derecho(p_studio_id, v_r.id, 'estudio_cancela_clase');
    bono := v_lib ->> 'bono';
    recuperacion_restituida := coalesce((v_lib ->> 'recuperacion_restituida')::boolean, false);

    -- La penalización de no-show de esta reserva, si la hay. Se lee SIN bloquear para saber su recibo; las que no estaban
    -- cobradas ni con recibo ya las dejó en OMITIDA_REVERTIDA el disparador al salir de NO_ASISTIO.
    -- La penalización de no-show de esta reserva, si la hay: la regla de dinero vive en UN sitio (`_resolver_penalizacion_no_show`).
    select pe.id into v_pen_id from public.penalizaciones as pe
     where pe.reserva_id = v_r.id and pe.studio_id = p_studio_id and pe.tipo = 'NO_SHOW';
    if found then
      penalizacion := public._resolver_penalizacion_no_show(p_studio_id, v_pen_id, p_puede_mover_dinero);
    end if;
    v_hechas := v_hechas || v_r.id;

    return next;
    exception when others then
      raise warning 'corregir_asistencias_de_sesion_cancelada: reserva % no corregida (%)', v_r.id, sqlstate;
      reserva_id := v_r.id;
      socio_id := v_r.socio_id;
      estado_previo := v_r.estado;
      bono := null;
      recuperacion_restituida := false;
      penalizacion := 'NO_CORREGIDA';
      return next;
    end;
  end loop;

  -- Repaso: penalizaciones de no-show CON RECIBO de reservas de esta clase que NO eran asistencias (p. ej. una CONFIRMADA con una
  -- penalización previa que ya se cobraba, o una reserva ya cancelada por el camino normal). Su recibo seguiría cobrable aunque la
  -- clase se cancele: se resuelve con la MISMA regla (anular solo con permiso de dinero y sin rastro de cobro; si no, conservar el
  -- recibo, desarmarlo y marcarlo «sin reintentos»). Idempotente: lo ya resuelto (recibo anulado o marcado) no vuelve a salir.
  for v_r in
    select r.id as id, r.socio_id as socio_id, pe.id as pen_id
      from public.penalizaciones as pe
      join public.reservas as r on r.id = pe.reserva_id and r.studio_id = pe.studio_id
      join public.recibos as rb on rb.id = pe.recibo_id and rb.studio_id = pe.studio_id
     where r.sesion_id = p_sesion_id and r.studio_id = p_studio_id and pe.tipo = 'NO_SHOW'
       and r.estado not in ('ASISTIDA', 'NO_ASISTIO') and not (r.id = any (v_hechas))
       and pe.estado in ('RECIBO_CREADO', 'FALLIDA', 'COBRADA', 'OMITIDA_REVERTIDA')
       and rb.estado <> 'ANULADO' and rb.tras_cancelar_cuota is distinct from 'SIN_REINTENTOS'
     order by r.id
  loop
    begin
      penalizacion := public._resolver_penalizacion_no_show(p_studio_id, v_r.pen_id, p_puede_mover_dinero);
      if penalizacion is not null then
        reserva_id := v_r.id;
        socio_id := v_r.socio_id;
        estado_previo := 'SOLO_PENALIZACION';
        bono := null;
        recuperacion_restituida := false;
        return next;
      end if;
    exception when others then
      raise warning 'corregir_asistencias_de_sesion_cancelada: penalización de la reserva % no resuelta (%)', v_r.id, sqlstate;
      -- No se calla: queda como pendiente (el servidor la cuenta y «Completar la cancelación» la reintenta).
      reserva_id := v_r.id;
      socio_id := v_r.socio_id;
      estado_previo := 'SOLO_PENALIZACION';
      bono := null;
      recuperacion_restituida := false;
      penalizacion := 'NO_CORREGIDA';
      return next;
    end;
  end loop;
end;
$function$;

revoke all on function public.corregir_asistencias_de_sesion_cancelada(text, text, boolean) from public, anon, authenticated;
grant execute on function public.corregir_asistencias_de_sesion_cancelada(text, text, boolean) to service_role;

comment on function public.corregir_asistencias_de_sesion_cancelada(text, text, boolean) is
  'Tras cancelar una clase futura: pasa a CANCELADA sus reservas ASISTIDA/NO_ASISTIO, libera sus derechos (bono, recuperación) y resuelve la penalización de no-show: la anula si no hay rastro de cobro y quien cancela mueve dinero; si hay dinero o un cobro en marcha, la señala para revisión y no la toca. Nunca reembolsa. Idempotente. Solo service_role. Clase ya empezada: no hace nada. Ver 20261222210000.';

-- ── «Sin reintentos» no se rearma ────────────────────────────────────────────
-- La marca `tras_cancelar_cuota = 'SIN_REINTENTOS'` la respeta el cobro automático al RESERVAR, pero un fallo de cobro posterior
-- (registrarFalloCobro), un Checkout que caduca o una devolución del banco vuelven a escribir `proximo_reintento`. Un recibo marcado
-- no puede volver a quedar armado, escriba quien escriba: se cierra aquí, en un único sitio. Solo quita el reintento programado;
-- no cambia estado, importe ni marcas de cobro, así que el rastro y el dinero se conservan.
create or replace function public.recibos_sin_reintentos_no_rearma()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.tras_cancelar_cuota = 'SIN_REINTENTOS' and new.proximo_reintento is not null then
    new.proximo_reintento := null;
  end if;
  return new;
end;
$function$;

revoke all on function public.recibos_sin_reintentos_no_rearma() from public, anon, authenticated;

-- Si hay una transacción larga sobre `recibos`, mejor fallar y reintentar que dejar encoladas las escrituras de cobros.
set lock_timeout = '5s';
drop trigger if exists trg_recibos_sin_reintentos_no_rearma on public.recibos;
create trigger trg_recibos_sin_reintentos_no_rearma
  before update of proximo_reintento, tras_cancelar_cuota on public.recibos
  for each row execute function public.recibos_sin_reintentos_no_rearma();

-- Reversión: drop trigger trg_recibos_sin_reintentos_no_rearma on public.recibos; drop function public.recibos_sin_reintentos_no_rearma();

-- ── Verificación: el estado FINAL ────────────────────────────────────────────
do $$
begin
  if has_function_privilege('anon', 'public.corregir_asistencias_de_sesion_cancelada(text,text,boolean)'::regprocedure, 'EXECUTE')
     or has_function_privilege('authenticated', 'public.corregir_asistencias_de_sesion_cancelada(text,text,boolean)'::regprocedure, 'EXECUTE')
     or not has_function_privilege('service_role', 'public.corregir_asistencias_de_sesion_cancelada(text,text,boolean)'::regprocedure, 'EXECUTE') then
    raise exception 'corregir_asistencias_de_sesion_cancelada tiene que ser solo del servidor';
  end if;
end $$;
