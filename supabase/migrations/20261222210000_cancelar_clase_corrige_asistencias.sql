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
--  3. Penalización de no-show ya con recibo (RECIBO_CREADO o FALLIDA): si el recibo se puede anular sin riesgo
--     (PENDIENTE o FALLIDO, sin cobro en marcha, sin factura) se anula y la penalización pasa a OMITIDA_REVERTIDA.
--     Si hay un cobro en marcha se DEJA como está y se devuelve `EN_CURSO_REVISAR`: una persona decide.
--     Una penalización ya COBRADA no se devuelve sola: se devuelve `COBRADA_REVISAR` para que se reembolse a mano.
--
-- Devuelve una fila por reserva corregida con el estado previo, el resultado del bono y de la penalización, para que el
-- servidor avise a la alumna, avise al estudio de lo que necesita revisión humana y deje constancia de quién lo hizo.
--
-- Concurrencia: toma la clase `for update` y después las reservas `for update` por id, el mismo orden que
-- `cancelar_reservas_de_sesion` y `reservar_plaza`. Un check-in o un «No vino» que llegue durante la corrección es un
-- UPDATE con compare-and-set sobre el estado: espera el candado de la reserva y, al reevaluar, ya no la encuentra.
-- Idempotente: una segunda llamada no encuentra filas ASISTIDA ni NO_ASISTIO y no devuelve nada.
--
-- Clase ya empezada: no hace nada. Una clase dada es historia (asistencias, liquidaciones, derechos) y esta función
-- no la reescribe.
--
-- Reversión: drop function public.corregir_asistencias_de_sesion_cancelada(text, text);
-- (no deshace nada ya escrito; solo deja de existir el paso).

create or replace function public.corregir_asistencias_de_sesion_cancelada(p_studio_id text, p_sesion_id text)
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
  v_pen record;
  v_recibo_anulado text;
  v_rb public.recibos%rowtype;
  v_res text;
begin
  if not public.es_llamada_servicio() and p_studio_id is distinct from public.current_studio_id() then
    raise exception 'STUDIO_MISMATCH';
  end if;
  if not public.es_llamada_servicio() and not public.puede_gestionar_calendario() then
    raise exception 'NO_AUTORIZADO';
  end if;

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

    -- La penalización de no-show de esta reserva, si la hay. Las que no estaban cobradas ni con recibo ya las dejó
    -- en OMITIDA_REVERTIDA el disparador al salir de NO_ASISTIO.
    select pe.id as id, pe.estado as estado, pe.recibo_id as recibo_id into v_pen
      from public.penalizaciones as pe
     where pe.reserva_id = v_r.id and pe.studio_id = p_studio_id and pe.tipo = 'NO_SHOW'
     for update;
    if found then
      if v_pen.estado in ('RECIBO_CREADO', 'FALLIDA') then
        penalizacion := null;
        v_recibo_anulado := null;
        v_rb := null;
        if v_pen.recibo_id is not null then
          select * into v_rb from public.recibos as rb
           where rb.id = v_pen.recibo_id and rb.studio_id = p_studio_id
           for update;
        end if;
        if v_pen.recibo_id is null then
          penalizacion := 'ANULADA';
        elsif v_rb.id is null then
          penalizacion := 'ANULADA'; -- recibo ya inexistente: nada que cobrar
        elsif v_rb.estado = 'COBRADO' or v_rb.fecha_cobro is not null or coalesce(v_rb.importe_devuelto, 0) > 0
              or v_rb.reembolso_stripe_id is not null or coalesce(v_rb.entrega_aplicada, false) or v_rb.conciliado_en is not null
              or exists (select 1 from public.devoluciones d where d.recibo_id = v_rb.id) then
          -- Hay (o hubo) dinero: no se anula ni se devuelve solo.
          penalizacion := 'COBRADA_REVISAR';
        elsif v_rb.estado in ('PENDIENTE', 'FALLIDO')
              and v_rb.checkout_session_id is null and v_rb.cobro_mostrador_checkout_session_id is null
              and v_rb.cobro_mostrador_pi is null and v_rb.cobro_off_session_clave is null
              and (v_rb.stripe_payment_intent_id is null or v_rb.estado = 'FALLIDO')
              and not exists (select 1 from public.facturas as f where f.recibo_id = v_rb.id) then
          update public.recibos as rb
             set estado = 'ANULADO', anulado_en = now(), proximo_reintento = null
           where rb.id = v_rb.id and rb.estado in ('PENDIENTE', 'FALLIDO')
          returning rb.id into v_recibo_anulado;
          if v_recibo_anulado is not null then penalizacion := 'ANULADA'; end if;
        end if;
        if penalizacion is null then
          -- Cobro posible en marcha: se desarma para que el dunning no lo cobre (una persona decide) y se señala.
          update public.recibos as rb set proximo_reintento = null
           where rb.id = v_pen.recibo_id and rb.estado = 'PENDIENTE' and rb.checkout_session_id is null
             and rb.cobro_mostrador_pi is null and rb.cobro_off_session_clave is null;
          penalizacion := 'EN_CURSO_REVISAR';
        elsif penalizacion = 'ANULADA' then
          update public.penalizaciones as pu
             set estado = 'OMITIDA_REVERTIDA', procesada_en = now()
           where pu.id = v_pen.id and pu.estado in ('RECIBO_CREADO', 'FALLIDA');
        end if;
      elsif v_pen.estado = 'OMITIDA_REVERTIDA' then
        penalizacion := 'ANULADA'; -- la acaba de revertir el disparador al salir de NO_ASISTIO: sin recibo, sin cobro
      elsif v_pen.estado = 'COBRADA' then
        penalizacion := 'COBRADA_REVISAR';
      end if;
    end if;

    return next;
  end loop;
end;
$function$;

revoke all on function public.corregir_asistencias_de_sesion_cancelada(text, text) from public, anon, authenticated;
grant execute on function public.corregir_asistencias_de_sesion_cancelada(text, text) to service_role;

comment on function public.corregir_asistencias_de_sesion_cancelada(text, text) is
  'Tras cancelar una clase futura: pasa a CANCELADA sus reservas ASISTIDA/NO_ASISTIO, libera sus derechos (bono, recuperación) y anula la penalización de no-show si el recibo se puede anular sin riesgo (si no, la señala para revisión). Idempotente. Solo service_role. Clase ya empezada: no hace nada. Ver 20261222210000.';

-- ── Verificación: el estado FINAL ────────────────────────────────────────────
do $$
begin
  if has_function_privilege('anon', 'public.corregir_asistencias_de_sesion_cancelada(text,text)'::regprocedure, 'EXECUTE')
     or has_function_privilege('authenticated', 'public.corregir_asistencias_de_sesion_cancelada(text,text)'::regprocedure, 'EXECUTE')
     or not has_function_privilege('service_role', 'public.corregir_asistencias_de_sesion_cancelada(text,text)'::regprocedure, 'EXECUTE') then
    raise exception 'corregir_asistencias_de_sesion_cancelada tiene que ser solo del servidor';
  end if;
end $$;
