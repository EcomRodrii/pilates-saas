-- Asistencia segura (Fase 0 de Tentare Manager, decisión del fundador del 21-dic-2026).
--
-- Problema que cierra (comprobado en código y en producción, solo lectura):
--   1. El barrido nocturno (`barrerNoShows`) marca NO_ASISTIO toda reserva CONFIRMADA de una clase «con lista»
--      ya terminada. En un estudio que tiene la lista activada pero no la pasa, eso convierte en no-show a casi
--      todas sus clientas cada noche. El trigger de penalización no distingue quién marcó el no-show: si ese
--      estudio pone un importe, se le cobra a todas (y hay estudios con el cobro automático encendido).
--   2. Una corrección hecha por una persona se pisaba: si alguien devolvía un no-show a CONFIRMADA, el barrido de
--      esa noche lo volvía a marcar; en una clase «sin lista», el check-in automático volvía a dar la asistencia
--      que la persona había quitado.
--   3. Esas correcciones no quedaban en ningún libro: no se sabía quién cambió qué.
--
-- Qué hace:
--   a) `studios.penalizar_no_show_automatico` (por defecto FALSE): un no-show que marcó el SISTEMA («sin
--      comprobar») no genera penalización salvo que el estudio lo pida expresamente. Uno que marcó una PERSONA
--      sigue penalizando como hasta hoy (con el importe y `penalizacion_aplica_no_show` de siempre).
--   b) `reservas.asistencia_correccion`: qué corrigió una persona al devolver la reserva a CONFIRMADA.
--      · NO_SHOW_QUITADO (quitó un «no vino»): ningún proceso automático vuelve a decidir esa reserva.
--      · ASISTENCIA_QUITADA (deshizo un «asistió»): el check-in automático no se la vuelve a dar, pero el barrido
--        nocturno sí la cierra como «sin comprobar» (NO_ASISTIO del SISTEMA), para que no se quede CONFIRMADA
--        para siempre en una clase terminada. Ese no-show no se cobra (ver a).
--      La escribe solo el trigger de origen, nunca quien hace el UPDATE: así ningún camino (panel, app, API) puede
--      olvidarse ni falsearla, y cualquier otro cambio de estado la limpia.
--   c) Las correcciones de asistencia de una persona (salir de ASISTIDA/NO_ASISTIO, o marcar un no-show) se
--      anotan en el libro de auditoría que ya existe (`auditoria_estudio`), con el mismo trigger que el dinero.
--      No se crea un segundo libro.
--
-- Impacto económico al escribir esta migración (consulta de solo lectura en producción, 21-dic-2026): ningún
-- estudio ni tipo de clase tiene importe de penalización por no-show y no hay ninguna fila en `penalizaciones`.
-- El cambio de comportamiento es 0 € hoy; protege a los estudios que lo activen después.
--
-- Nada se rellena hacia atrás: las reservas ya resueltas conservan su estado y su origen.

-- ── a) Política del estudio ───────────────────────────────────────────────────────────────────────────────
alter table public.studios
  add column if not exists penalizar_no_show_automatico boolean not null default false;
comment on column public.studios.penalizar_no_show_automatico is
  'Si TRUE, un no-show marcado por el sistema (barrido nocturno de una clase con lista sin pasar) también genera penalización. Por defecto FALSE: solo penaliza el no-show que marca una persona.';
-- La propietaria lo cambia desde Configuración con su sesión (mismo patrón que el resto de ajustes del estudio).
grant update (penalizar_no_show_automatico) on public.studios to authenticated;

-- ── b) Corrección humana ──────────────────────────────────────────────────────────────────────────────────
alter table public.reservas
  add column if not exists asistencia_correccion text
  check (asistencia_correccion is null or asistencia_correccion in ('ASISTENCIA_QUITADA', 'NO_SHOW_QUITADO'));
comment on column public.reservas.asistencia_correccion is
  'Qué corrigió una persona al devolver esta reserva a CONFIRMADA: NO_SHOW_QUITADO (ningún proceso automático la vuelve a decidir) o ASISTENCIA_QUITADA (el check-in automático no la vuelve a dar; el barrido nocturno la cierra como «sin comprobar»). La escribe solo trg_reservas_asistencia_origen; cualquier otro cambio de estado la limpia. NULL = sin corrección.';

-- Mismo contrato que 20261112233833 (si quien escribe no dice el origen, es una persona; al salir de
-- ASISTIDA/NO_ASISTIO se limpia) y además lleva `asistencia_correccion`.
-- Volver a CONFIRMADA desde ASISTIDA/NO_ASISTIO solo lo hace una persona (deshacer, revertir el no-show): ningún
-- proceso automático lo hace, así que se anota siempre.
-- `reservas` tiene GRANT ALL a authenticated (0000_base) y el equipo puede hacer UPDATE por RLS: por eso lo que
-- llegue en `asistencia_correccion` se ignora y se calcula aquí. INSERT no hace falta: desde DB-1
-- (20260928135442) solo insertan las RPC del motor y el service-role, y ninguno la rellena.
create or replace function public.trg_reservas_asistencia_origen()
returns trigger
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $$
begin
  new.asistencia_correccion := case when old.estado is distinct from new.estado then null else old.asistencia_correccion end;
  if new.estado in ('ASISTIDA', 'NO_ASISTIO') then
    if old.estado is distinct from new.estado
       and new.asistencia_origen is not distinct from old.asistencia_origen then
      new.asistencia_origen := 'PERSONA';
    end if;
  elsif old.estado in ('ASISTIDA', 'NO_ASISTIO') then
    new.asistencia_origen := null;
    if new.estado = 'CONFIRMADA' then
      new.asistencia_correccion := case old.estado when 'ASISTIDA' then 'ASISTENCIA_QUITADA' else 'NO_SHOW_QUITADO' end;
    end if;
  end if;
  return new;
end;
$$;
-- El trigger `trg_reservas_asistencia_origen` (BEFORE UPDATE) ya existe y apunta a esta función: no se recrea.

-- ── a) Penalización: el no-show del sistema solo penaliza si el estudio lo pide ─────────────────────────
-- Cuerpo copiado de 20261110121922 (la última versión, la que hay en producción). Único cambio: la condición
-- sobre `asistencia_origen`. Es un trigger AFTER, así que `new.asistencia_origen` ya es el definitivo (lo fijó
-- el BEFORE de arriba). El lado de «salir de NO_ASISTIO» no cambia: una penalización ya cobrada no se toca.
create or replace function public.trigger_detectar_penalizacion_no_show()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_importe numeric;
  v_tipo_clase_id text;
begin
  if new.estado = 'NO_ASISTIO' and old.estado is distinct from 'NO_ASISTIO' then
    -- R-8: defensa en profundidad.
    select tipo_clase_id into v_tipo_clase_id from sesiones where id = new.sesion_id and studio_id = new.studio_id;
    select coalesce(tc.penalizacion_importe_eur, st.penalizacion_importe_eur)
      into v_importe
      from studios st
      left join tipos_clase tc on tc.id = v_tipo_clase_id and tc.studio_id = st.id
     where st.id = new.studio_id and coalesce(st.penalizacion_aplica_no_show, true)
       -- Asistencia segura: «sin comprobar» (lo marcó el sistema) no es una falta penalizable por defecto, y nunca
       -- en una clase donde no se pasa lista (misma regla que `sePasaLista` en lib/checkin/pasar-lista.ts: el tipo
       -- de clase manda, si no el estudio, y sin dato se pasa lista).
       and (new.asistencia_origen is distinct from 'SISTEMA'
            or (st.penalizar_no_show_automatico and coalesce(tc.requiere_checkin_qr, st.requiere_checkin_qr, true)));
    if v_importe is not null and v_importe > 0 and new.socio_id is not null then
      insert into penalizaciones (id, studio_id, socio_id, reserva_id, tipo, importe, estado)
        values ('pen-' || gen_random_uuid()::text, new.studio_id, new.socio_id, new.id, 'NO_SHOW', v_importe, 'DETECTADA')
        on conflict (reserva_id, tipo) do nothing;
    end if;
  elsif old.estado = 'NO_ASISTIO' and new.estado is distinct from 'NO_ASISTIO' then
    update penalizaciones
       set estado = 'OMITIDA_REVERTIDA', procesada_en = now()
     where reserva_id = new.id and tipo = 'NO_SHOW'
       and estado in (
         'DETECTADA', 'PENDIENTE_APROBACION',
         'OMITIDA_FRANQUICIA', 'OMITIDA_SIN_TARJETA', 'OMITIDA_SIN_CONSENTIMIENTO', 'OMITIDA_COMPENSADA', 'OMITIDA_SIN_CUOTA'
       );
  end if;

  return new;
end;
$function$;

-- Permisos por escrito (lo exige lib/rgpd-grants-anon-guardias-contrato.test.ts para toda SECURITY DEFINER).
revoke all on function public.trigger_detectar_penalizacion_no_show() from public, anon, authenticated;
grant execute on function public.trigger_detectar_penalizacion_no_show() to service_role;

-- ── c) Correcciones de asistencia en el libro de auditoría ──────────────────────────────────────────────
-- Reutiliza `auditar_cambio_dinero()` (20260925152253): solo anota lo que hace una persona con su sesión
-- (`auth.uid()` no nulo), con su rol en la sede, y solo las columnas que cambiaron. Los procesos automáticos
-- escriben con service-role y no se anotan (no son correcciones de nadie). El check-in normal
-- (CONFIRMADA → ASISTIDA) tampoco: es el día a día, no una corrección.
-- Contexto: la clase. Excluidas: la propia marca de corrección (ruido: se deduce del estado anterior) y los datos
-- de terceros o texto libre.
drop trigger if exists trg_auditar_reservas on public.reservas;
create trigger trg_auditar_reservas
  after update on public.reservas
  for each row
  when (old.estado is distinct from new.estado and (old.estado in ('ASISTIDA', 'NO_ASISTIO') or new.estado = 'NO_ASISTIO'))
  execute function public.auditar_cambio_dinero('sesion_id', 'asistencia_correccion,nombre_externo,id_cliente_externo,valoracion_experiencia,cancelada_motivo');
