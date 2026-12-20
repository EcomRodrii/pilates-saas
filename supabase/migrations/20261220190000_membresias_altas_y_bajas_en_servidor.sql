-- ─────────────────────────────────────────────────────────────────────────────
-- Membresías: el alta, las bajas y los cambios de cuota, decididos en la base
-- (20-dic-2026). Correcciones de la revisión independiente de #3192, sobre las
-- funciones ya en vigor (20261220130000…180000 NO se editan: ya están aplicadas).
--
-- 1) `asignar_plan_completo`:
--    · con una cuota mensual PAUSADA no se asigna otra mensual → CUOTA_PAUSADA;
--    · un bono o una clase suelta CONVIVEN con la cuota mensual (manual o de Stripe): no
--      la dan de baja ni tocan su renovación; solo otra cuota mensual la sustituye;
--    · lo que se da de baja tiene que ser EXACTAMENTE las suscripciones activas de
--      la clienta que no conservan saldo (nunca dos cuotas activas por una ficha
--      desfasada) → PLAN_ANTERIOR_CAMBIADO. Una cuota cobrada por Stripe no se
--      cancela aquí: con un bono o una clase suelta se queda como está; otra cuota
--      mensual que la sustituiría → CUOTA_STRIPE (antes se gestiona en Stripe);
--    · la matrícula 'NO' es solo de una cortesía, y una cortesía no lleva recibo;
--    · candados en un único orden: clienta → estudio (capacidad) → lo demás;
--    · el cupo con `tarifa_altas_exigir` (la misma regla, sin duplicarla);
--    · un id que existe en otro estudio no se trata como reintento.
-- 2) `cambiar_cuota_al_renovar`: mismo orden de candados, rechaza cortesías y
--    comprueba la capacidad del estudio con la cuota nueva ya contada.
-- 3) `cambiar_cuota_con_diferencia`: rechaza cortesías (parche con ancla exacta).
-- 4) Suscripciones: las altas solo las crea el servidor. Desde el panel, una que ya
--    existe no cambia de clienta, plan, inicio ni Stripe, no gana sesiones, su fecha
--    queda en la ventana de la pantalla y NO se reactiva (→ 7). Una cortesía no se
--    alarga (sí se puede acortar). `cambiar_cuota_con_diferencia` toma los candados en
--    el mismo orden y exige la capacidad del estudio.
-- 5) `registrar_venta_pos` (Caja), con las reglas del panel: candado sobre la clienta,
--    nunca dos cuotas mensuales (activa, pausada, de Stripe o vendida sin entregar),
--    no vuelve a vender un periodo ya pagado (se reactiva) y la matrícula cuenta otra
--    venta con plan aún sin entregar.
-- 6) La matrícula del alta cuenta también una venta de la Caja aún sin entregar, y el
--    periodo ya pagado que usó el servidor para el importe se comprueba DENTRO de la
--    transacción (`periodo_cuota_anterior`, con los recibos bloqueados).
-- 7) `reactivar_suscripcion`: reactivar lo decide la base (periodo pagado → sin cobro;
--    recibo pendiente → ese; vencido → ciclo nuevo con recibo; cortesía → con permiso y
--    auditoría; Stripe y pausadas, no).
--
-- Re-ejecutable. Despliegue: aplicar y desplegar la app de este PR seguidos. Entre
-- una cosa y otra, «Reactivar» de la app anterior queda rechazado (no reactiva gratis);
-- todo lo demás de la app anterior sigue funcionando.
-- Reversión: ver la descripción del PR.
-- ─────────────────────────────────────────────────────────────────────────────

set lock_timeout = '5s';

-- ── 1) Alta completa ────────────────────────────────────────────────────────
-- ── 0) El periodo ya cubierto por una cuota anterior, leído DENTRO de la transacción ──
-- Espejo de `periodoDeCuotaAnterior` (lib/billing/prorrateo.ts): una cuota mensual
-- (ciclo de 1 mes) de ESTE plan, cancelada y con fin >= hoy, cuyo ÚLTIMO recibo está
-- cobrado ('pagado') o por cobrar ('pendiente'). Bloquea esos recibos (FOR SHARE): una
-- anulación a la vez espera a que termine el alta, o el alta ve la anulación.
create or replace function public.periodo_cuota_anterior(p_studio_id text, p_socio_id text, p_plan_id text, p_hoy date)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_estado text;
  v_mejor jsonb := null;
begin
  for r in
    select s.id, s.fecha_fin from public.suscripciones s
      join public.planes_tarifa pt on pt.id = s.plan_id and pt.studio_id = s.studio_id
     where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.plan_id = p_plan_id
       and s.estado = 'CANCELADA' and s.fecha_fin >= p_hoy
       and pt.tipo = 'MENSUAL' and coalesce(pt.periodicidad_meses, 1) = 1
     order by s.id
  loop
    v_estado := null;
    select rc.estado into v_estado from public.recibos rc
     where rc.studio_id = p_studio_id and rc.suscripcion_id = r.id
     order by rc.fecha_vencimiento desc nulls last,
              case when rc.estado = 'COBRADO' then 0 when rc.estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO') then 1 else 2 end, rc.id
     limit 1
     for share;
    if not found then
      -- Vendida en la Caja: su pago es la venta (sin recibo propio).
      select case v.estado when 'PAGADA' then 'COBRADO' when 'PENDIENTE_PAGO' then 'PENDIENTE' end into v_estado
        from public.ventas_pos_lineas l join public.ventas_pos v on v.id = l.venta_id
       where v.studio_id = p_studio_id and l.suscripcion_id = r.id
       order by v.id desc
       limit 1
       for share of v;
    end if;
    v_estado := case when v_estado = 'COBRADO' then 'pagado'
                     when v_estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO') then 'pendiente' end;
    if v_estado is not null and (v_mejor is null or r.fecha_fin > (v_mejor ->> 'fecha_fin')::date) then
      v_mejor := jsonb_build_object('fecha_fin', r.fecha_fin, 'estado', v_estado);
    end if;
  end loop;
  return v_mejor;
end
$$;

revoke all on function public.periodo_cuota_anterior(text, text, text, date) from public, anon, authenticated;
grant execute on function public.periodo_cuota_anterior(text, text, text, date) to service_role;

-- ─ Una única garantía de alta mensual: compra online, Caja y ficha ─────────────
-- La compra online reserva su alta en la base ANTES de cobrar, en la plaza de siempre
-- (`tarifa_altas_plazas`, con su ciclo de vida: referencia del cobro, entrega y
-- liberación solo cuando Stripe confirma que ya no puede cobrarse). Ahora también sin
-- máximo de altas, y con la clienta: mientras esa compra esté en curso, ni la ficha, ni
-- la Caja, ni reactivar, ni otra compra online le dan otra cuota mensual. El bono no
-- entra: solo cuenta lo MENSUAL.
-- RGPD: `socio_id` vincula la reserva a la clienta. Sale en su exportación (lib/socios/exportar-datos-socia.ts, sin
-- las referencias técnicas). La supresión (20261220191000) borra las que no se cobraron y SEUDONIMIZA el resto (sin
-- ficha y con clave neutra; quedan para el cupo y Stripe). Plazo de conservación: pendiente de la asesoría.
alter table public.tarifa_altas_plazas add column if not exists socio_id text;
create index if not exists idx_tarifa_altas_plazas_socio_en_curso on public.tarifa_altas_plazas (socio_id)
  where socio_id is not null and estado in ('RESERVADA', 'CONFIRMADA');

-- ¿Tiene la clienta una compra online de cuota en curso (reservada o cobrada sin entregar)?
-- Quien llama ya tiene el candado de la clienta.
create or replace function public.cuota_reserva_online(p_studio_id text, p_socio_id text, p_excluir_clave text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tarifa_altas_plazas z
      join public.planes_tarifa pt on pt.id = z.plan_id and pt.studio_id = z.studio_id
     where z.studio_id = p_studio_id and z.socio_id = p_socio_id
       and z.estado in ('RESERVADA', 'CONFIRMADA') and pt.tipo = 'MENSUAL'
       and (p_excluir_clave is null or z.clave <> p_excluir_clave)
       and not exists (select 1 from public.suscripciones s where s.id = z.suscripcion_id)
       -- Cobrada y a medio entregar: bloquea mientras Stripe reintenta la entrega (3 días); después es un
       -- cobro para revisar a mano (aviso en Sentry), no un bloqueo eterno de la clienta.
       and (z.suscripcion_id is null or z.updated_at > now() - interval '3 days'))
$$;

-- La entrega de un cobro que la base rechaza (la clienta ya tenía cuota) suelta su plaza: el cobro queda
-- como recibo para revisar y la plaza no debe seguir contando como «compra en curso».
create or replace function public.tarifa_altas_soltar_entrega_rechazada(p_ref text, p_suscripcion_id text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with u as (
    update public.tarifa_altas_plazas z set estado = 'LIBERADA', updated_at = now()
     where z.stripe_ref = p_ref and z.suscripcion_id = p_suscripcion_id and z.estado in ('RESERVADA', 'CONFIRMADA')
       and not exists (select 1 from public.suscripciones s where s.id = p_suscripcion_id)
    returning 1
  ) select exists (select 1 from u)
$$;
revoke all on function public.tarifa_altas_soltar_entrega_rechazada(text, text) from public, anon, authenticated;
grant execute on function public.tarifa_altas_soltar_entrega_rechazada(text, text) to service_role;
revoke all on function public.cuota_reserva_online(text, text, text) from public, anon, authenticated;
grant execute on function public.cuota_reserva_online(text, text, text) to service_role;

-- La reserva de la compra online, ahora con la clienta. Sin clienta (o sin ser cuota)
-- es exactamente la de antes; la app anterior la sigue llamando igual.
drop function if exists public.tarifa_altas_reservar(text, text, text, timestamptz, uuid);
create or replace function public.tarifa_altas_reservar(
  p_plan_id text, p_studio_id text, p_clave text, p_expira_en timestamptz, p_id uuid default null, p_socio_id text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
  v_ctrl boolean;
  v_tipo text;
  v_cuota boolean;
  v_plaza public.tarifa_altas_plazas%rowtype;
begin
  select tipo, coalesce(controla_capacidad, false) into v_tipo, v_ctrl
    from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id;
  v_ctrl := coalesce(v_ctrl, false);
  v_cuota := p_socio_id is not null and v_tipo = 'MENSUAL';
  if v_cuota then
    -- La clienta primero: el mismo orden que la ficha, la Caja y reactivar.
    perform 1 from public.socios where id = p_socio_id and studio_id = p_studio_id for update;
    if not found then raise exception 'SOCIO_NO_ENCONTRADO'; end if;
  end if;
  if v_ctrl then perform pg_advisory_xact_lock(hashtextextended('capacidad:' || p_studio_id, 0)); end if;
  if v_cuota then
    select * into v_plaza from public.tarifa_altas_plazas where plan_id = p_plan_id and clave = p_clave;
    -- Un reintento del mismo intento conserva su reserva (no vuelve a decidir).
    if not (found and v_plaza.estado in ('RESERVADA', 'CONFIRMADA')) then
      if exists (select 1 from public.suscripciones s join public.planes_tarifa pt on pt.id = s.plan_id
                  where s.studio_id = p_studio_id and s.socio_id = p_socio_id
                    and s.estado in ('ACTIVA', 'PAUSADA') and pt.tipo = 'MENSUAL')
         or exists (select 1 from public.ventas_pos v
                      join public.ventas_pos_lineas l on l.venta_id = v.id
                      join public.planes_tarifa pt on pt.id = l.referencia_id
                     where v.studio_id = p_studio_id and v.socio_id = p_socio_id
                       and v.estado in ('PAGADA', 'PENDIENTE_PAGO') and l.tipo = 'PLAN'
                       and l.suscripcion_id is null and pt.tipo = 'MENSUAL')
         or public.cuota_reserva_online(p_studio_id, p_socio_id, p_clave) then
        raise exception 'CUOTA_YA_ACTIVA';
      end if;
    end if;
  end if;

  v_id := public.tarifa_altas_reservar_base(p_plan_id, p_studio_id, p_clave, p_expira_en, p_id);
  if v_id is null and v_cuota then
    -- Sin máximo de altas: la reserva aparta igualmente el alta de esta clienta.
    select * into v_plaza from public.tarifa_altas_plazas where plan_id = p_plan_id and clave = p_clave;
    if found and v_plaza.estado in ('RESERVADA', 'CONFIRMADA') then
      v_id := v_plaza.id;
      if p_id is not null and v_plaza.id <> p_id then
        update public.tarifa_altas_plazas set id = p_id where id = v_plaza.id;
        v_id := p_id;
      end if;
    elsif found then
      update public.tarifa_altas_plazas
         set estado = 'RESERVADA', expira_en = p_expira_en, stripe_ref = null, suscripcion_id = null,
             intento = intento + 1, updated_at = now(), id = coalesce(p_id, id)
       where id = v_plaza.id
      returning id into v_id;
    else
      insert into public.tarifa_altas_plazas (id, studio_id, plan_id, clave, expira_en)
      values (coalesce(p_id, gen_random_uuid()), p_studio_id, p_plan_id, p_clave, p_expira_en)
      returning id into v_id;
    end if;
  end if;
  if v_cuota and v_id is not null then
    update public.tarifa_altas_plazas set socio_id = p_socio_id where id = v_id and socio_id is distinct from p_socio_id;
  end if;
  if v_ctrl and v_id is not null then
    -- Con la reserva ya contada: si no cabe, se deshace entera (excepción).
    perform public.capacidad_exigir(p_plan_id, p_studio_id, null, false);
  end if;
  return v_id;
end;
$function$;
revoke all on function public.tarifa_altas_reservar(text, text, text, timestamptz, uuid, text) from public, anon, authenticated;
grant execute on function public.tarifa_altas_reservar(text, text, text, timestamptz, uuid, text) to service_role;

-- La garantía final, para TODAS las vías (también la entrega de lo cobrado y cualquier
-- escritura futura): al confirmar la transacción, la clienta no puede quedar con dos
-- cuotas mensuales activas o pausadas. Diferida porque los cambios de cuota insertan la
-- nueva antes de dar de baja la anterior en la misma transacción. Bajo el candado de la
-- clienta, la segunda transacción ve la primera ya confirmada.
create or replace function public.suscripciones_una_cuota_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado text;
  v_plan text;
begin
  -- Solo al ENTRAR en una cuota (alta, reactivar, cambio de plan o de clienta): renovar, pausar o reanudar
  -- una cuota que ya lo era no se juzga aquí, para no romper cobros ya hechos si hubiera duplicados heredados.
  if tg_op = 'UPDATE' and old.estado in ('ACTIVA', 'PAUSADA') and new.estado in ('ACTIVA', 'PAUSADA')
     and old.plan_id is not distinct from new.plan_id and old.socio_id is not distinct from new.socio_id then
    return null;
  end if;
  select s.estado, s.plan_id into v_estado, v_plan from public.suscripciones s where s.id = new.id;
  if v_estado is null or v_estado not in ('ACTIVA', 'PAUSADA') then return null; end if;
  if not exists (select 1 from public.planes_tarifa pt where pt.id = v_plan and pt.studio_id = new.studio_id and pt.tipo = 'MENSUAL') then
    return null;
  end if;
  -- `no key update`: serializa a las transacciones de esta clienta sin chocar con el KEY SHARE que
  -- la clave foránea de su propia suscripción ya tomó (con `for update` serían interbloqueos).
  perform 1 from public.socios where id = new.socio_id and studio_id = new.studio_id for no key update;
  if exists (select 1 from public.suscripciones s join public.planes_tarifa pt on pt.id = s.plan_id
              where s.studio_id = new.studio_id and s.socio_id = new.socio_id and s.id <> new.id
                and s.estado in ('ACTIVA', 'PAUSADA') and pt.tipo = 'MENSUAL') then
    raise exception 'CUOTA_YA_ACTIVA' using errcode = 'P0001';
  end if;
  return null;
end
$$;
revoke all on function public.suscripciones_una_cuota_trg() from public, anon, authenticated;

-- El candado de la clienta ANTES que el de capacidad (`trg_suscripciones_cap_0_candado`, que va después por
-- orden alfabético) también para quien escribe la suscripción sin haberla bloqueado (la entrega de lo cobrado):
-- el mismo orden que la reserva, la ficha, la Caja y reactivar, sin interbloqueos.
create or replace function public.suscripciones_candado_socia_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.estado in ('ACTIVA', 'PAUSADA')
     and (tg_op = 'INSERT' or old.estado not in ('ACTIVA', 'PAUSADA')
          or old.plan_id is distinct from new.plan_id or old.socio_id is distinct from new.socio_id)
     and exists (select 1 from public.planes_tarifa pt where pt.id = new.plan_id and pt.studio_id = new.studio_id and pt.tipo = 'MENSUAL') then
    perform 1 from public.socios where id = new.socio_id and studio_id = new.studio_id for no key update;
  end if;
  return new;
end
$$;
revoke all on function public.suscripciones_candado_socia_trg() from public, anon, authenticated;
drop trigger if exists trg_suscripciones_a_candado_socia on public.suscripciones;
create trigger trg_suscripciones_a_candado_socia
  before insert or update of estado, plan_id, socio_id on public.suscripciones
  for each row execute function public.suscripciones_candado_socia_trg();
drop trigger if exists trg_suscripciones_una_cuota on public.suscripciones;
create constraint trigger trg_suscripciones_una_cuota
  after insert or update of estado, plan_id, socio_id on public.suscripciones
  deferrable initially deferred
  for each row execute function public.suscripciones_una_cuota_trg();

create or replace function public.asignar_plan_completo(
  p_studio_id text,
  p_socio_id text,
  p_suscripcion jsonb,
  p_recibo_cuota jsonb,
  p_matricula text,
  p_matricula_recibo_id text,
  p_cancelar text[],
  p_auditoria jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cols text;
  v_plan public.planes_tarifa%rowtype;
  v_sus_id text := p_suscripcion ->> 'id';
  v_primera boolean;
  v_importe_matricula numeric := 0;
  v_canceladas int;
  v_cancelar text[] := coalesce(p_cancelar, '{}');
  v_anulados jsonb := '[]'::jsonb;
  v_pendientes text[];
  v_estudio_existente text;
  v_esperadas text[];
  v_periodo jsonb;
begin
  if p_matricula is null or p_matricula not in ('COBRAR_SI_TOCA', 'EXIMIR', 'NO') then
    raise exception 'modo de matrícula no válido' using errcode = '22023';
  end if;
  if jsonb_typeof(p_suscripcion) is distinct from 'object' or coalesce(v_sus_id, '') = ''
     or p_suscripcion ->> 'studio_id' is distinct from p_studio_id
     or p_suscripcion ->> 'socio_id' is distinct from p_socio_id
     or p_suscripcion ->> 'estado' is distinct from 'ACTIVA' then
    raise exception 'suscripción no válida' using errcode = '22023';
  end if;
  if p_recibo_cuota is not null and (
       jsonb_typeof(p_recibo_cuota) is distinct from 'object'
       or p_recibo_cuota ->> 'studio_id' is distinct from p_studio_id
       or p_recibo_cuota ->> 'socio_id' is distinct from p_socio_id
       or p_recibo_cuota ->> 'suscripcion_id' is distinct from v_sus_id
       or p_recibo_cuota ->> 'estado' is distinct from 'PENDIENTE'
       or coalesce((p_recibo_cuota ->> 'importe')::numeric, 0) <= 0) then
    raise exception 'recibo de la cuota no válido' using errcode = '22023';
  end if;
  if p_auditoria is null or (
       jsonb_typeof(p_auditoria) is distinct from 'object'
       or p_auditoria ->> 'tabla' is distinct from 'suscripciones'
       or p_auditoria ->> 'fila_id' is distinct from v_sus_id
       or p_auditoria ->> 'studio_id' is distinct from p_studio_id
       or p_auditoria ->> 'socio_id' is distinct from p_socio_id
       or coalesce(p_auditoria -> 'contexto' ->> 'accion', '') = '') then
    raise exception 'la auditoría no corresponde a la suscripción' using errcode = '22023';
  end if;
  if v_sus_id = any(v_cancelar) then
    raise exception 'no se puede dar de baja el plan que se asigna' using errcode = '22023';
  end if;
  -- La matrícula 'NO' es la de una cortesía y solo la suya; y una cortesía no lleva recibo.
  if (p_matricula = 'NO') is distinct from coalesce((p_suscripcion ->> 'es_cortesia')::boolean, false)
     or (p_matricula = 'NO' and p_recibo_cuota is not null) then
    raise exception 'modo de matrícula no válido' using errcode = '22023';
  end if;

  -- Candado sobre la clienta: dos altas a la vez se serializan (la matrícula, una vez).
  perform 1 from public.socios where id = p_socio_id and studio_id = p_studio_id for update;
  if not found then
    raise exception 'SOCIA_NO_ENCONTRADA' using errcode = 'P0002';
  end if;
  -- Y el del estudio, ANTES de tocar ninguna suscripción ni tarifa (ver cabecera).
  perform pg_advisory_xact_lock(hashtextextended('capacidad:' || p_studio_id, 0));

  -- Reintento de un alta ya guardada: DUPLICADO antes que nada (ver cabecera). Un id
  -- de otro estudio no es un reintento: no se dice que existe.
  select s.studio_id into v_estudio_existente from public.suscripciones s where s.id = v_sus_id;
  if found then
    if v_estudio_existente = p_studio_id then
      raise exception 'DUPLICADO' using errcode = '23505';
    end if;
    raise exception 'suscripción no válida' using errcode = '22023';
  end if;

  select * into v_plan from public.planes_tarifa
   where id = p_suscripcion ->> 'plan_id' and studio_id = p_studio_id;
  if not found or v_plan.activo is not true then
    raise exception 'PLAN_NO_VALIDO' using errcode = 'P0001';
  end if;

  -- ¿Primer plan de pago? Misma condición que `registrar_venta_pos` (20261220140000).
  v_primera := not exists (
    select 1 from public.suscripciones s
      left join public.planes_tarifa pt on pt.id = s.plan_id
     where s.studio_id = p_studio_id and s.socio_id = p_socio_id
       and (pt.id is null or (not pt.es_prueba and pt.tipo <> 'PUNTUAL' and not s.es_cortesia)))
    -- Una venta de la Caja con un plan de pago aún sin entregar (cobrada o esperando el
    -- cobro con tarjeta) ya decidió la matrícula: la suscripción llega después, en otra
    -- transacción, y el alta del panel no debe cobrarla otra vez.
    and not exists (
    select 1 from public.ventas_pos v
      join public.ventas_pos_lineas l on l.venta_id = v.id
      join public.planes_tarifa pt on pt.id = l.referencia_id
     where v.studio_id = p_studio_id and v.socio_id = p_socio_id
       and v.estado in ('PAGADA', 'PENDIENTE_PAGO')
       and l.tipo = 'PLAN' and l.suscripcion_id is null
       and not pt.es_prueba and pt.tipo <> 'PUNTUAL');
  -- Una cuota PAUSADA vuelve a estar activa al reanudarse: con otra mensual nueva
  -- quedarían dos y la renovación cobraría las dos. Antes, se reanuda o se da de baja.
  if v_plan.tipo = 'MENSUAL' and exists (
       select 1 from public.suscripciones s join public.planes_tarifa pt on pt.id = s.plan_id
        where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'PAUSADA' and pt.tipo = 'MENSUAL') then
    raise exception 'CUOTA_PAUSADA' using errcode = 'P0001';
  end if;
  -- Una cuota vendida en la Caja y aún sin entregar es una cuota: al entregarse quedarían dos.
  if v_plan.tipo = 'MENSUAL' and exists (
       select 1 from public.ventas_pos v
         join public.ventas_pos_lineas l on l.venta_id = v.id
         join public.planes_tarifa pt on pt.id = l.referencia_id
        where v.studio_id = p_studio_id and v.socio_id = p_socio_id
          and v.estado in ('PAGADA', 'PENDIENTE_PAGO') and l.tipo = 'PLAN'
          and l.suscripcion_id is null and pt.tipo = 'MENSUAL') then
    raise exception 'CUOTA_EN_CAJA' using errcode = 'P0001';
  end if;
  -- Ni con una compra online de cuota en curso (se cobraría además).
  if v_plan.tipo = 'MENSUAL' and public.cuota_reserva_online(p_studio_id, p_socio_id) then
    raise exception 'CUOTA_EN_CURSO' using errcode = 'P0001';
  end if;
  if p_matricula = 'EXIMIR' and not (v_primera and coalesce(v_plan.matricula, 0) > 0) then
    raise exception 'NADA_QUE_EXIMIR' using errcode = 'P0001';
  end if;

  -- Lo que se da de baja: nunca saldo ya pagado (bono con sesiones, clase suelta)...
  if exists (
    select 1 from public.suscripciones s join public.planes_tarifa pt on pt.id = s.plan_id
     where s.id = any(v_cancelar) and s.studio_id = p_studio_id and s.socio_id = p_socio_id
       and (pt.tipo = 'PUNTUAL' or (pt.tipo = 'BONO' and coalesce(s.sesiones_restantes, 0) > 0))) then
    raise exception 'SALDO_EN_PLAN_ANTERIOR' using errcode = 'P0001';
  end if;
  -- ...y EXACTAMENTE sus activas sin saldo (ver cabecera): ni una más ni una menos.
  select coalesce(array_agg(s.id order by s.id), '{}') into v_esperadas
    from public.suscripciones s left join public.planes_tarifa pt on pt.id = s.plan_id
   where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
     and not coalesce(pt.tipo = 'PUNTUAL' or (pt.tipo = 'BONO' and coalesce(s.sesiones_restantes, 0) > 0), false)
     -- Un bono o una clase suelta CONVIVEN con la cuota mensual, manual o de Stripe (decisión
     -- de producto, 20-dic): no la cancelan ni tocan su renovación ni su próximo cobro. Solo
     -- otra cuota mensual la sustituye (acción explícita; si es de Stripe, antes en Stripe).
     -- La misma regla que `suscripcionesQueDaDeBajaElAlta` (lib/billing/alta-bajas.ts).
     and not (v_plan.tipo <> 'MENSUAL' and (coalesce(pt.tipo = 'MENSUAL', false) or s.stripe_subscription_id is not null));
  if v_esperadas is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(v_cancelar) as x) then
    raise exception 'PLAN_ANTERIOR_CAMBIADO' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.suscripciones s
              where s.id = any(v_cancelar) and s.studio_id = p_studio_id and s.stripe_subscription_id is not null) then
    raise exception 'CUOTA_STRIPE' using errcode = 'P0001';
  end if;
  if cardinality(v_cancelar) > 0 then
    -- Los recibos pendientes de lo que se da de baja: la política del estudio puede
    -- anularlos (trigger al cancelar) y eso queda en la auditoría de este alta.
    select coalesce(array_agg(r.id), '{}') into v_pendientes from public.recibos r
     where r.suscripcion_id = any(v_cancelar) and r.studio_id = p_studio_id and r.estado = 'PENDIENTE';
    update public.suscripciones set estado = 'CANCELADA'
     where id = any(v_cancelar) and studio_id = p_studio_id and socio_id = p_socio_id and estado = 'ACTIVA';
    get diagnostics v_canceladas = row_count;
    if v_canceladas <> cardinality(v_cancelar) then
      raise exception 'PLAN_ANTERIOR_CAMBIADO' using errcode = 'P0001';
    end if;
    select coalesce(jsonb_agg(r.id), '[]'::jsonb) into v_anulados from public.recibos r
     where r.id = any(v_pendientes) and r.estado = 'ANULADO';
  end if;

  -- Cupo de altas de la tarifa (lo de `tarifa_altas_trg_alta` con el JWT del personal),
  -- con el candado del estudio ya cogido arriba.
  perform public.tarifa_altas_exigir(v_plan.id, p_studio_id);

  -- El periodo ya cubierto que usó el servidor para el importe, comprobado aquí, con los
  -- candados cogidos: si un recibo se anuló o cobró entre medias, no se guarda nada.
  if coalesce((p_auditoria -> 'contexto' ->> 'prorrateo_aplicable')::boolean, false) then
    v_periodo := public.periodo_cuota_anterior(p_studio_id, p_socio_id, v_plan.id, (p_suscripcion ->> 'fecha_inicio')::date);
    if v_periodo is distinct from nullif(p_auditoria -> 'contexto' -> 'periodo_heredado', 'null'::jsonb) then
      raise exception 'PERIODO_CAMBIADO' using errcode = 'P0001';
    end if;
  end if;

  -- La suscripción (columnas que trae; las demás, su valor por defecto).
  select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_suscripcion) as t(k);
  execute format('insert into public.suscripciones (%s) select %s from jsonb_populate_record(null::public.suscripciones, $1)', v_cols, v_cols)
    using p_suscripcion;
  -- Con la nueva ya contada: si no cabe, se deshace todo (`capacidad_trg_bloqueo` con JWT).
  if coalesce(v_plan.controla_capacidad, false) then
    perform public.capacidad_exigir(v_plan.id, p_studio_id, null, false);
  end if;

  if p_recibo_cuota is not null then
    select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_recibo_cuota) as t(k);
    execute format('insert into public.recibos (%s) select %s from jsonb_populate_record(null::public.recibos, $1)', v_cols, v_cols)
      using p_recibo_cuota;
  end if;

  -- Matrícula: recibo APARTE y sin suscripción (no es de ningún ciclo).
  if p_matricula = 'COBRAR_SI_TOCA' and v_primera and coalesce(v_plan.matricula, 0) > 0 then
    if coalesce(p_matricula_recibo_id, '') !~ '^rec-[A-Za-z0-9_-]{4,120}$' then
      raise exception 'id del recibo de matrícula no válido' using errcode = '22023';
    end if;
    v_importe_matricula := public.reservar_matricula(v_plan.id, p_studio_id);
    if v_importe_matricula > 0 then
      insert into public.recibos
        (id, studio_id, socio_id, suscripcion_id, concepto, importe, estado,
         fecha_vencimiento, fecha_cobro, fecha_devolucion, intentos_reintento)
      values
        (p_matricula_recibo_id, p_studio_id, p_socio_id, null, 'Matrícula — ' || v_plan.nombre, v_importe_matricula, 'PENDIENTE',
         (p_suscripcion ->> 'fecha_inicio')::date, null, null, 0);
    end if;
  end if;

  -- La auditoría del alta, con lo que decidió la base (matrícula) y lo que se dio de
  -- baja. Va en la misma transacción: sin ella no hay alta. (El trigger de auditoría
  -- de la base solo registra sesiones del navegador; esto es su relevo con actor.)
  p_auditoria := jsonb_set(p_auditoria, '{despues}',
    coalesce(p_auditoria -> 'despues', '{}'::jsonb) || jsonb_build_object(
      'importe_matricula', v_importe_matricula,
      'recibo_matricula_id', case when v_importe_matricula > 0 then p_matricula_recibo_id end,
      'recibo_cuota_id', p_recibo_cuota ->> 'id',
      'importe_cuota', (p_recibo_cuota ->> 'importe')::numeric,
      'canceladas', to_jsonb(v_cancelar),
      'recibos_anulados', v_anulados));
  select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_auditoria) as t(k);
  execute format('insert into public.auditoria_estudio (%s) select %s from jsonb_populate_record(null::public.auditoria_estudio, $1)', v_cols, v_cols)
    using p_auditoria;

  return jsonb_build_object(
    'importe_matricula', v_importe_matricula,
    'recibo_matricula_id', case when v_importe_matricula > 0 then p_matricula_recibo_id end,
    'matricula_eximida', p_matricula = 'EXIMIR');
end;
$function$;

revoke all on function public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb) from public;
revoke all on function public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb) from anon;
revoke all on function public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb) from authenticated;
grant execute on function public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb) to service_role;

do $verifica$
declare
  f constant regprocedure := 'public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
    raise exception 'asignar_plan_completo es ejecutable desde el cliente';
  end if;
  if not has_function_privilege('service_role', f, 'EXECUTE') then
    raise exception 'asignar_plan_completo no es ejecutable por service_role';
  end if;
end
$verifica$;

-- ── 2) Cambiar la cuota al renovar ───────────────────────────────────────────
create or replace function public.cambiar_cuota_al_renovar(
  p_studio_id text,
  p_socio_id text,
  p_sus_actual_id text,
  p_plan_nuevo_id text,
  p_hoy date,
  p_fecha_fin_esperada date
) returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_actual public.suscripciones%rowtype;
  v_plan public.planes_tarifa%rowtype;
  v_plan_actual public.planes_tarifa%rowtype;
  v_nueva_id text := 'sus-renov-' || p_sus_actual_id;
begin
  -- Candados en el mismo orden que `asignar_plan_completo`: la clienta, el estudio
  -- (capacidad) y después la cuota y las tarifas. Así un alta y un cambio de la misma
  -- clienta a la vez se esperan en vez de bloquearse entre sí.
  perform 1 from public.socios where id = p_socio_id and studio_id = p_studio_id for update;
  perform pg_advisory_xact_lock(hashtextextended('capacidad:' || p_studio_id, 0));
  -- Candado sobre la cuota que se cambia: dos peticiones a la vez se serializan.
  select * into v_actual from public.suscripciones
   where id = p_sus_actual_id and studio_id = p_studio_id
   for update;
  if not found then
    raise exception 'cuota no encontrada' using errcode = 'P0002';
  end if;

  -- Reintento: el cambio ya se hizo (la antigua está CANCELADA y la nueva es de ESTA
  -- clienta y de ESTE plan). Si la nueva existe pero la antigua volvió a estar
  -- activa, no es un reintento: se rechaza para no dejar dos cuotas activas.
  if exists (select 1 from public.suscripciones where id = v_nueva_id and studio_id = p_studio_id) then
    if v_actual.estado = 'CANCELADA'
       and exists (select 1 from public.suscripciones
                    where id = v_nueva_id and studio_id = p_studio_id
                      and socio_id = p_socio_id and plan_id = p_plan_nuevo_id) then
      return jsonb_build_object('ya_hecho', true, 'suscripcion_id', v_nueva_id);
    end if;
    raise exception 'este cambio ya se hizo con otro plan o la cuota se reactivó' using errcode = 'P0001';
  end if;

  if v_actual.estado <> 'ACTIVA' or v_actual.socio_id is distinct from p_socio_id then
    raise exception 'la cuota ya no está activa o no es de esta clienta' using errcode = 'P0001';
  end if;
  -- Una cuota gestionada por Stripe se cancelaría aquí sin avisar a Stripe.
  if v_actual.stripe_subscription_id is not null then
    raise exception 'cuota gestionada por Stripe' using errcode = 'P0001';
  end if;
  -- Una cortesía no se cambia a una cuota de pago heredando su periodo: no pagaría la
  -- matrícula y seguiría contando como «sin plan de pago». Se le asigna un plan.
  if v_actual.es_cortesia then
    raise exception 'la cuota es una cortesía' using errcode = 'P0001';
  end if;
  if v_actual.plan_id = p_plan_nuevo_id then
    raise exception 'ya tiene ese plan' using errcode = 'P0001';
  end if;
  select * into v_plan_actual from public.planes_tarifa
   where id = v_actual.plan_id and studio_id = p_studio_id;
  if not found or v_plan_actual.tipo <> 'MENSUAL' then
    raise exception 'la cuota actual no es una cuota mensual' using errcode = 'P0001';
  end if;
  -- La nueva no hereda la baja (a fin de periodo o con preaviso fuera de plazo):
  -- renovaría y la baja se perdería. Se quita antes, a la vista.
  if coalesce(v_actual.baja_al_vencer, false) or v_actual.baja_efectiva_en is not null then
    raise exception 'la cuota tiene la baja programada' using errcode = 'P0001';
  end if;
  -- Lo que la ruta decidió vale solo si la cuota sigue como la leyó, y el periodo que
  -- se hereda tiene que seguir en curso.
  if v_actual.fecha_fin is distinct from p_fecha_fin_esperada then
    raise exception 'la fecha de renovación ha cambiado' using errcode = 'P0001';
  end if;
  if v_actual.fecha_fin is null or v_actual.fecha_fin < p_hoy then
    raise exception 'la cuota no tiene un periodo en curso' using errcode = 'P0001';
  end if;
  -- Heredar el periodo da por hecho que está pagado: con un recibo sin cobrar,
  -- cancelar la antigua le aplicaría la política de recibos al cancelar una cuota.
  if exists (select 1 from public.recibos
              where studio_id = p_studio_id and suscripcion_id = p_sus_actual_id
                and estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO', 'DEVUELTO')) then
    raise exception 'la cuota tiene un recibo sin cobrar' using errcode = 'P0001';
  end if;

  select * into v_plan from public.planes_tarifa
   where id = p_plan_nuevo_id and studio_id = p_studio_id;
  if not found or v_plan.tipo <> 'MENSUAL' or v_plan.activo is not true
     or coalesce(v_plan.periodicidad_meses, 1) <> 1 then
    raise exception 'plan nuevo no válido' using errcode = 'P0001';
  end if;
  -- Subir al renovar cobraría el precio nuevo sin el aviso de subida (el cron lo busca
  -- en el último cobro de ESA cuota). Para subir: cobrar la diferencia o ciclo nuevo.
  if v_plan.precio > v_plan_actual.precio then
    raise exception 'subida de precio al renovar' using errcode = 'P0001';
  end if;
  -- El saldo de una cuota con sesiones repartidas se cuenta por cuota: la nueva
  -- empezaría el mismo periodo con el cupo entero.
  if v_plan.reparto_sesiones is not null or v_plan_actual.reparto_sesiones is not null then
    raise exception 'cuota con sesiones repartidas' using errcode = 'P0001';
  end if;

  -- La nueva es un alta en su tarifa: respeta su máximo de altas.
  perform public.tarifa_altas_exigir(p_plan_nuevo_id, p_studio_id);

  insert into public.suscripciones
    (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin,
     sesiones_restantes, stripe_subscription_id, baja_al_vencer)
  values
    (v_nueva_id, p_studio_id, p_socio_id, p_plan_nuevo_id, 'ACTIVA', p_hoy, v_actual.fecha_fin,
     null, null, coalesce(v_actual.baja_al_vencer, false));
  -- Con service_role el trigger de capacidad no la frena: se comprueba aquí, con la
  -- nueva ya contada y la antigua ya dada de baja. Si no cabe, se deshace todo.
  update public.suscripciones set estado = 'CANCELADA'
   where id = p_sus_actual_id and studio_id = p_studio_id;
  perform public.capacidad_exigir(p_plan_nuevo_id, p_studio_id, null, false);

  return jsonb_build_object('ya_hecho', false, 'suscripcion_id', v_nueva_id);
end;
$function$;

revoke execute on function public.cambiar_cuota_al_renovar(text, text, text, text, date, date) from public;
revoke execute on function public.cambiar_cuota_al_renovar(text, text, text, text, date, date) from anon;
revoke execute on function public.cambiar_cuota_al_renovar(text, text, text, text, date, date) from authenticated;
grant execute on function public.cambiar_cuota_al_renovar(text, text, text, text, date, date) to service_role;

-- Verificación: nadie del cliente puede ejecutarla (no se fía del comentario).
do $verifica$
declare
  f oid := 'public.cambiar_cuota_al_renovar(text, text, text, text, date, date)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
    raise exception 'cambiar_cuota_al_renovar es ejecutable desde el cliente';
  end if;
  if not has_function_privilege('service_role', f, 'EXECUTE') then
    raise exception 'cambiar_cuota_al_renovar no es ejecutable por service_role';
  end if;
end
$verifica$;

-- ── 3) Cambiar la cuota cobrando la diferencia: sin cortesías ──────────────
do $$
declare
  v_def text;
  c_antes constant text := E'     or coalesce(v_plan.periodicidad_meses, 1) <> 1 then\n    raise exception \'plan nuevo no válido\' using errcode = \'P0001\';\n  end if;\n';
  c_ahora constant text := c_antes || E'  -- Una cortesía no se cambia a una cuota de pago heredando su periodo.\n  if v_actual.es_cortesia then\n    raise exception \'la cuota es una cortesía\' using errcode = \'P0001\';\n  end if;\n';
  v_veces int;
begin
  v_def := pg_get_functiondef('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure);
  if position('la cuota es una cortesía' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de cambiar_cuota_con_diferencia (cortesía): se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;


do $$
declare
  v_def text;
  -- El ancla es el SELECT que bloquea la cuota, no el comentario que lo precede: la función
  -- viva en producción no lo conserva.
  c_antes constant text := E'  select * into v_actual from public.suscripciones\n   where id = p_sus_actual_id and studio_id = p_studio_id\n   for update;\n';
  c_ahora constant text := E'  -- Candados en el mismo orden que `asignar_plan_completo`: la clienta, el estudio\n  -- (capacidad) y después la cuota y las tarifas.\n  perform 1 from public.socios where id = p_socio_id and studio_id = p_studio_id for update;\n  perform pg_advisory_xact_lock(hashtextextended(\'capacidad:\' || p_studio_id, 0));\n' || c_antes;
  v_veces int;
begin
  v_def := pg_get_functiondef('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure);
  if position('Candados en el mismo orden que `asignar_plan_completo`' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de cambiar_cuota_con_diferencia (candados): se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;

-- ── 4) Suscripciones: altas solo por servidor; la cortesía, intocable ───────
create or replace function public.suscripciones_cortesia_solo_servidor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.es_cortesia)
     or (tg_op = 'UPDATE' and new.es_cortesia is distinct from old.es_cortesia) then
    -- PostgREST entra como `authenticated`/`anon`; el servidor, como `service_role`;
    -- las funciones SECURITY DEFINER, como su dueña. Solo las dos primeras se frenan.
    if current_user in ('authenticated', 'anon') then
      raise exception 'CORTESIA_SOLO_SERVIDOR' using errcode = '42501';
    end if;
  end if;
  -- Una cortesía no pasa a ser de pago desde el navegador: quitarle la baja al
  -- vencer («Deshacer») o reactivarla haría que la renovación la cobrara sin
  -- matrícula y seguiría contando como «sin plan de pago». Para seguir, se le
  -- asigna un plan de pago (que es cuando se cobra la matrícula).
  -- Tampoco se alarga ni se cambia de plan desde el navegador (seguiría sin cobrarse).
  if tg_op = 'UPDATE' and old.es_cortesia and current_user in ('authenticated', 'anon')
     and ((old.baja_al_vencer and not coalesce(new.baja_al_vencer, false))
          or (old.estado = 'CANCELADA' and new.estado is distinct from 'CANCELADA')
          or new.plan_id is distinct from old.plan_id
          or (new.fecha_fin is distinct from old.fecha_fin
              and (new.fecha_fin is null or old.fecha_fin is null or new.fecha_fin > old.fecha_fin))) then
    raise exception 'CORTESIA_NO_SE_RENUEVA' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function public.suscripciones_cortesia_solo_servidor() from public, anon, authenticated;

drop trigger if exists trg_suscripciones_cortesia_solo_servidor on public.suscripciones;
create trigger trg_suscripciones_cortesia_solo_servidor
  before insert or update of es_cortesia, baja_al_vencer, estado, plan_id, fecha_fin on public.suscripciones
  for each row execute function public.suscripciones_cortesia_solo_servidor();

-- El personal ya no da de alta suscripciones con su JWT: el panel las crea en el
-- servidor (`asignar_plan_completo`, con recibo, matrícula, permiso de cortesía y
-- auditoría). Con el INSERT abierto, cualquiera que mueva dinero (también recepción sin
-- el permiso de cortesías) podía crear por la API un plan sin recibo ni auditoría:
-- una cortesía encubierta que además contaría como «plan de pago» para la matrícula.
-- Las demás vías (TPV, checkout, importación, clase suelta) ya escriben con service_role.
drop policy if exists suscripciones_escritura_insert on public.suscripciones;

-- Desde el panel (JWT del personal) una suscripción que ya existe solo se cancela, se
-- programa o quita su baja, se reactiva o se le mueve la fecha de renovación dentro de
-- la ventana de la pantalla. No cambia de clienta, plan, estudio, inicio o Stripe, no
-- gana sesiones (salvo al reactivarla, con las de su plan) y no queda una segunda cuota
-- mensual activa. Lo demás lo hace el servidor (service_role) o las funciones de la base.
create or replace function public.suscripciones_panel_limites()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_reactiva boolean;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.studio_id is distinct from old.studio_id or new.socio_id is distinct from old.socio_id
     or new.plan_id is distinct from old.plan_id or new.fecha_inicio is distinct from old.fecha_inicio
     or new.stripe_subscription_id is distinct from old.stripe_subscription_id then
    raise exception 'SUSCRIPCION_SOLO_SERVIDOR' using errcode = '42501';
  end if;
  v_reactiva := old.estado = 'CANCELADA' and new.estado in ('ACTIVA', 'PAUSADA');
  -- Reactivar decide si hay que cobrar (periodo pagado, recibo pendiente o ciclo
  -- nuevo): lo hace `reactivar_suscripcion` desde el servidor, nunca el navegador.
  if v_reactiva then
    raise exception 'REACTIVAR_POR_SERVIDOR' using errcode = '42501';
  end if;
  if coalesce(new.sesiones_restantes, 0) > coalesce(old.sesiones_restantes, 0) then
    raise exception 'SUSCRIPCION_SOLO_SERVIDOR' using errcode = '42501';
  end if;
  if new.fecha_fin is distinct from old.fecha_fin and new.fecha_fin is not null
     and (new.fecha_fin < public.hoy_estudio() or new.fecha_fin > public.hoy_estudio() + 400) then
    raise exception 'FECHA_FUERA_DE_PLAZO' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function public.suscripciones_panel_limites() from public, anon, authenticated;

drop trigger if exists trg_suscripciones_panel_limites on public.suscripciones;
create trigger trg_suscripciones_panel_limites
  before update on public.suscripciones
  for each row execute function public.suscripciones_panel_limites();

-- Reactivar una suscripción CANCELADA, decidido en la base con los candados cogidos:
--   · cortesía: solo si el servidor la autoriza (permiso de cortesías); sin cobro;
--   · periodo vigente y su último recibo cobrado: sin cobrar, con lo que le quedaba;
--   · periodo vigente con su último recibo por cobrar: se recupera ESE recibo, no otro;
--   · lo demás (vencido, sin recibo, anulado o devuelto): ciclo nuevo desde hoy con su
--     recibo (lo calcula el servidor, `p_ciclo`), nunca acceso gratis sin querer;
--   · una cuota que cobra Stripe no se reactiva aquí (ni recibo local); una PAUSADA se
--     reanuda con sus condiciones de pausa (`descongelar_suscripcion`), no se reactiva.
-- `p_confirmar = false` solo calcula (lo que ve recepción antes de confirmar); al
-- confirmar, el importe tiene que ser el que vio.
create or replace function public.reactivar_suscripcion(
  p_studio_id text,
  p_suscripcion_id text,
  p_hoy date,
  p_ciclo jsonb,
  p_recibo_id text,
  p_cortesia_autorizada boolean,
  p_confirmar boolean,
  p_importe_esperado numeric,
  p_auditoria jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_socio text;
  v_sus public.suscripciones%rowtype;
  v_plan public.planes_tarifa%rowtype;
  v_ultimo record;
  v_vigente boolean;
  v_caso text;
  v_ciclo_nuevo boolean := false;
  v_venta text;
  v_importe numeric := 0;
  v_recibo_id text;
  v_fecha_fin date;
  v_sesiones integer;
  v_cols text;
begin
  if p_hoy is null or p_confirmar is null then
    raise exception 'petición no válida' using errcode = '22023';
  end if;
  select socio_id into v_socio from public.suscripciones where id = p_suscripcion_id and studio_id = p_studio_id;
  if not found then
    raise exception 'SUSCRIPCION_NO_ENCONTRADA' using errcode = 'P0002';
  end if;
  -- Mismo orden de candados que el alta: clienta, estudio (capacidad), suscripción.
  perform 1 from public.socios where id = v_socio and studio_id = p_studio_id for update;
  perform pg_advisory_xact_lock(hashtextextended('capacidad:' || p_studio_id, 0));
  select * into v_sus from public.suscripciones where id = p_suscripcion_id and studio_id = p_studio_id for update;
  if v_sus.socio_id is distinct from v_socio then
    raise exception 'NO_CANCELADA' using errcode = 'P0001';
  end if;
  if v_sus.estado = 'PAUSADA' then
    raise exception 'CUOTA_PAUSADA' using errcode = 'P0001';
  end if;
  if v_sus.estado <> 'CANCELADA' then
    raise exception 'NO_CANCELADA' using errcode = 'P0001';
  end if;
  if v_sus.stripe_subscription_id is not null then
    raise exception 'CUOTA_STRIPE' using errcode = 'P0001';
  end if;
  select * into v_plan from public.planes_tarifa where id = v_sus.plan_id and studio_id = p_studio_id;
  if not found then
    raise exception 'PLAN_NO_VALIDO' using errcode = 'P0001';
  end if;
  if v_plan.tipo = 'MENSUAL' and exists (
       select 1 from public.suscripciones s join public.planes_tarifa pt on pt.id = s.plan_id
        where s.studio_id = p_studio_id and s.socio_id = v_socio and s.id <> v_sus.id
          and s.estado in ('ACTIVA', 'PAUSADA') and pt.tipo = 'MENSUAL')
     or exists (
       select 1 from public.ventas_pos v
         join public.ventas_pos_lineas l on l.venta_id = v.id
         join public.planes_tarifa pt on pt.id = l.referencia_id
        where v.studio_id = p_studio_id and v.socio_id = v_socio
          and v.estado in ('PAGADA', 'PENDIENTE_PAGO') and l.tipo = 'PLAN'
          and l.suscripcion_id is null and pt.tipo = 'MENSUAL')
     or (v_plan.tipo = 'MENSUAL' and public.cuota_reserva_online(p_studio_id, v_socio)) then
    raise exception 'CUOTA_DUPLICADA' using errcode = 'P0001';
  end if;

  v_vigente := case when v_plan.tipo = 'MENSUAL' then coalesce(v_sus.fecha_fin >= p_hoy, false)
                    else (v_sus.fecha_fin is null or v_sus.fecha_fin >= p_hoy) and coalesce(v_sus.sesiones_restantes, 0) > 0 end;
  -- El «último recibo», con el mismo desempate que `periodo_cuota_anterior` y el servidor.
  select r.id, r.estado, r.importe, r.fecha_vencimiento, r.es_renovacion into v_ultimo from public.recibos r
   where r.studio_id = p_studio_id and r.suscripcion_id = v_sus.id
   order by r.fecha_vencimiento desc nulls last,
            case when r.estado = 'COBRADO' then 0 when r.estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO') then 1 else 2 end, r.id
   limit 1
   for update;
  if v_ultimo.id is null then
    -- Sin recibo propio: si se vendió en la Caja, su pago es la venta.
    select v.estado into v_venta
      from public.ventas_pos_lineas l join public.ventas_pos v on v.id = l.venta_id
     where v.studio_id = p_studio_id and l.suscripcion_id = v_sus.id
     order by v.id desc
     limit 1
     for share of v;
  end if;

  if coalesce(v_sus.es_cortesia, false) then
    if not coalesce(p_cortesia_autorizada, false) then
      raise exception 'SIN_PERMISO_CORTESIA' using errcode = '42501';
    end if;
    v_caso := 'CORTESIA';
    v_ciclo_nuevo := not v_vigente;
  elsif exists (select 1 from public.recibos r
                 where r.studio_id = p_studio_id and r.suscripcion_id = v_sus.id and r.estado = 'FALLIDO') then
    -- Impagado tras los reintentos: ningún proceso lo vuelve a cobrar solo. Se cobra (o
    -- se anula) en Pagos antes de reactivar: ni acceso con la deuda olvidada ni otro recibo.
    raise exception 'RECIBO_IMPAGADO' using errcode = 'P0001';
  elsif v_vigente and v_ultimo.estado = 'COBRADO' then
    v_caso := 'PERIODO_PAGADO';
  elsif v_vigente and v_ultimo.estado in ('PENDIENTE', 'EN_CURSO') then
    v_caso := 'RECIBO_PENDIENTE';
    v_importe := round(v_ultimo.importe, 2);
    v_recibo_id := v_ultimo.id;
  elsif v_plan.tipo = 'MENSUAL' and v_ultimo.estado in ('PENDIENTE', 'EN_CURSO')
        and not coalesce(v_ultimo.es_renovacion, false) and v_ultimo.fecha_vencimiento >= v_sus.fecha_fin then
    -- Vencida con un recibo MANUAL por cobrar de este periodo: cobrarlo no alarga la cuota y
    -- un ciclo nuevo sería un segundo cobro del mismo periodo. Que lo revisen.
    raise exception 'REVISAR_PAGO' using errcode = 'P0001';
  elsif v_plan.tipo = 'MENSUAL' and v_ultimo.estado in ('PENDIENTE', 'EN_CURSO')
        and coalesce(v_ultimo.es_renovacion, false) and v_ultimo.fecha_vencimiento >= v_sus.fecha_fin then
    -- Vencida con su recibo de RENOVACIÓN aún por cobrar (la renovación alarga la cuota al
    -- cobrarlo): es el recibo de este periodo; se reutiliza, no se crea otro. Si ese periodo
    -- también pasó, es una deuda antigua: que la revisen.
    if p_hoy >= (v_sus.fecha_fin + make_interval(months => greatest(coalesce(v_plan.periodicidad_meses, 1), 1)))::date then
      raise exception 'REVISAR_PAGO' using errcode = 'P0001';
    end if;
    v_caso := 'RECIBO_PENDIENTE';
    v_importe := round(v_ultimo.importe, 2);
    v_recibo_id := v_ultimo.id;
  elsif v_vigente and coalesce(v_plan.precio, 0) = 0 then
    v_caso := 'PERIODO_PAGADO';
  elsif v_vigente and v_ultimo.id is null and v_venta = 'PAGADA' then
    v_caso := 'PERIODO_PAGADO';
  elsif v_vigente and v_ultimo.id is null then
    -- Vigente y sin recibo ni venta cobrada (periodo heredado de otra cuota, importada o
    -- venta aún por cobrar): no se cobra otra vez a ciegas ni se regala; que lo revisen.
    raise exception 'REVISAR_PAGO' using errcode = 'P0001';
  else
    v_caso := 'NUEVO_CICLO';
    v_ciclo_nuevo := true;
  end if;

  v_fecha_fin := v_sus.fecha_fin;
  v_sesiones := v_sus.sesiones_restantes;
  if v_ciclo_nuevo then
    if jsonb_typeof(p_ciclo) is distinct from 'object'
       or jsonb_typeof(p_ciclo -> 'importe') is distinct from 'number' then
      raise exception 'ciclo no válido' using errcode = '22023';
    end if;
    v_fecha_fin := (p_ciclo ->> 'fecha_fin')::date;
    v_sesiones := (p_ciclo ->> 'sesiones_restantes')::integer;
    v_importe := case when v_caso = 'CORTESIA' then 0 else round((p_ciclo ->> 'importe')::numeric, 2) end;
    if v_importe < 0 or v_importe > coalesce(v_plan.precio, 0)
       or (v_fecha_fin is not null and v_fecha_fin < p_hoy)
       or (v_plan.tipo = 'MENSUAL' and v_fecha_fin is null)
       or (v_sesiones is not null and (v_sesiones < 0 or v_sesiones > coalesce(v_plan.sesiones, v_sesiones))) then
      raise exception 'ciclo no válido' using errcode = '22023';
    end if;
  end if;

  if not p_confirmar then
    return jsonb_build_object('caso', v_caso, 'importe', v_importe, 'recibo_id', v_recibo_id,
      'fecha_fin', v_fecha_fin, 'sesiones_restantes', v_sesiones, 'ciclo_nuevo', v_ciclo_nuevo);
  end if;
  if p_importe_esperado is null or round(p_importe_esperado, 2) <> v_importe
     or (p_ciclo ->> 'caso_esperado') is distinct from v_caso then
    raise exception 'REACTIVACION_CAMBIADA' using errcode = 'P0001';
  end if;

  -- Vuelve a ocupar plaza: el cupo de la tarifa y la capacidad del estudio, como un alta.
  perform public.tarifa_altas_exigir(v_plan.id, p_studio_id);
  update public.suscripciones
     set estado = 'ACTIVA',
         fecha_inicio = case when v_ciclo_nuevo then p_hoy else fecha_inicio end,
         fecha_fin = v_fecha_fin,
         sesiones_restantes = v_sesiones,
         -- Una cortesía sigue sin renovarse; lo demás vuelve a renovarse con normalidad.
         baja_al_vencer = coalesce(v_sus.es_cortesia, false)
   where id = v_sus.id and studio_id = p_studio_id;
  if coalesce(v_plan.controla_capacidad, false) then
    perform public.capacidad_exigir(v_plan.id, p_studio_id, null, false);
  end if;

  if v_caso = 'NUEVO_CICLO' and v_importe > 0 then
    if coalesce(p_recibo_id, '') !~ '^rec-[A-Za-z0-9_-]{4,120}$' then
      raise exception 'id del recibo no válido' using errcode = '22023';
    end if;
    insert into public.recibos
      (id, studio_id, socio_id, suscripcion_id, concepto, importe, estado,
       fecha_vencimiento, fecha_cobro, fecha_devolucion, intentos_reintento)
    values
      (p_recibo_id, p_studio_id, v_socio, v_sus.id, left(coalesce(nullif(p_ciclo ->> 'concepto', ''), v_plan.nombre), 200),
       v_importe, 'PENDIENTE', p_hoy, null, null, 0);
    v_recibo_id := p_recibo_id;
  end if;

  if jsonb_typeof(p_auditoria) is distinct from 'object' then
    raise exception 'auditoría no válida' using errcode = '22023';
  end if;
  p_auditoria := jsonb_set(p_auditoria, '{despues}',
    coalesce(p_auditoria -> 'despues', '{}'::jsonb) || jsonb_build_object(
      'estado', 'ACTIVA', 'caso', v_caso, 'importe', v_importe, 'recibo_id', v_recibo_id,
      'fecha_fin', v_fecha_fin, 'sesiones_restantes', v_sesiones));
  select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_auditoria) as t(k);
  execute format('insert into public.auditoria_estudio (%s) select %s from jsonb_populate_record(null::public.auditoria_estudio, $1)', v_cols, v_cols)
    using p_auditoria;

  return jsonb_build_object('caso', v_caso, 'importe', v_importe, 'recibo_id', v_recibo_id,
    'fecha_fin', v_fecha_fin, 'sesiones_restantes', v_sesiones, 'ciclo_nuevo', v_ciclo_nuevo);
end;
$function$;

revoke all on function public.reactivar_suscripcion(text, text, date, jsonb, text, boolean, boolean, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.reactivar_suscripcion(text, text, date, jsonb, text, boolean, boolean, numeric, jsonb) to service_role;

-- El cambio cobrando la diferencia ya exigía el cupo de la tarifa (20261217100000);
-- ahora también la capacidad del estudio, como el alta y el cambio al renovar.
do $$
declare
  v_def text;
  c_ret constant text := E'  return jsonb_build_object(\'ya_hecho\', false';
  v_veces int;
begin
  v_def := pg_get_functiondef('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure);
  if position('Cupo y capacidad como el alta' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_ret, ''))) / length(c_ret);
  if v_veces <> 1 then raise exception 'parche de diferencia (capacidad): se esperaba 1 coincidencia y hay %', v_veces; end if;
  execute replace(v_def, c_ret, E'  -- Cupo y capacidad como el alta: con la nueva contada y la antigua cancelada, si no\n  -- cabe en el estudio se deshace todo.\n  perform public.capacidad_exigir(p_plan_nuevo_id, p_studio_id, null, false);\n' || c_ret);
end $$;

-- ── 5) TPV: candado sobre la clienta antes de decidir la matrícula ──────────
do $$
declare
  f constant regprocedure := 'public.registrar_venta_pos(text,text,text,jsonb,text,numeric,text,text,text,uuid,text,numeric,text,text,text,numeric,boolean)'::regprocedure;
  v_def text;
  c_antes constant text := E'        v_matricula_evaluada := true;\n';
  c_ahora constant text := c_antes || E'        -- El mismo candado sobre la clienta que `asignar_plan_completo`: una venta en la\n        -- Caja y un alta en el panel a la vez no ven las dos «primer plan».\n        PERFORM 1 FROM public.socios WHERE id = p_socio_id AND studio_id = p_studio_id FOR UPDATE;\n';
  v_veces int;
begin
  v_def := pg_get_functiondef(f);
  if position('PERFORM 1 FROM public.socios WHERE id = p_socio_id AND studio_id = p_studio_id FOR UPDATE' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de registrar_venta_pos (candado): se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;

-- ── Verificación final (no se fía de los comentarios) ───────────────────────
-- La Caja con las mismas reglas que el panel: nunca dos cuotas mensuales (activa,
-- pausada, de Stripe o vendida en otra venta aún sin entregar), el periodo ya pagado de
-- una cuota cancelada de ese plan no se vende otra vez (se reactiva), y la matrícula
-- cuenta también otra venta con plan aún sin entregar.
do $$
declare
  f constant regprocedure := 'public.registrar_venta_pos(text,text,text,jsonb,text,numeric,text,text,text,uuid,text,numeric,text,text,text,numeric,boolean)'::regprocedure;
  v_def text;
  c_cuota constant text := E'      IF p_socio_id IS NULL AND v_plan_tipo = \'MENSUAL\' THEN\n        RAISE EXCEPTION \'CUOTA_SIN_CLIENTA:%\', v_nombre;\n      END IF;\n';
  c_cuota_nuevo constant text := c_cuota || E'      IF p_socio_id IS NOT NULL AND v_plan_tipo = \'MENSUAL\' THEN\n        PERFORM 1 FROM public.socios WHERE id = p_socio_id AND studio_id = p_studio_id FOR UPDATE;\n        IF EXISTS (SELECT 1 FROM public.suscripciones s JOIN public.planes_tarifa pt ON pt.id = s.plan_id\n                    WHERE s.studio_id = p_studio_id AND s.socio_id = p_socio_id\n                      AND s.estado IN (\'ACTIVA\', \'PAUSADA\') AND pt.tipo = \'MENSUAL\')\n           OR EXISTS (SELECT 1 FROM public.ventas_pos v\n                        JOIN public.ventas_pos_lineas l ON l.venta_id = v.id\n                        JOIN public.planes_tarifa pt ON pt.id = l.referencia_id\n                       WHERE v.studio_id = p_studio_id AND v.socio_id = p_socio_id AND v.id <> p_venta_id\n                         AND v.estado IN (\'PAGADA\', \'PENDIENTE_PAGO\') AND l.tipo = \'PLAN\'\n                         AND l.suscripcion_id IS NULL AND pt.tipo = \'MENSUAL\')\n           OR (SELECT coalesce(sum(greatest(coalesce((e->>\'cantidad\')::int, 1), 1)), 0) FROM jsonb_array_elements(p_lineas) e\n                 JOIN public.planes_tarifa pt ON pt.id = e->>\'referenciaId\' AND pt.studio_id = p_studio_id\n                WHERE e->>\'tipo\' = \'PLAN\' AND pt.tipo = \'MENSUAL\') > 1\n           OR public.cuota_reserva_online(p_studio_id, p_socio_id) THEN\n          RAISE EXCEPTION \'CUOTA_YA_ACTIVA:%\', v_nombre;\n        END IF;\n        IF public.periodo_cuota_anterior(p_studio_id, p_socio_id, v_ref, public.hoy_estudio()) IS NOT NULL THEN\n          RAISE EXCEPTION \'PERIODO_YA_PAGADO:%\', v_nombre;\n        END IF;\n      END IF;\n';
  c_mat constant text := E'            AND (pt.id IS NULL OR (NOT pt.es_prueba AND pt.tipo <> \'PUNTUAL\' AND NOT s.es_cortesia))\n        ) THEN\n';
  c_mat_nuevo constant text := E'            AND (pt.id IS NULL OR (NOT pt.es_prueba AND pt.tipo <> \'PUNTUAL\' AND NOT s.es_cortesia))\n        ) AND NOT EXISTS (\n          -- Otra venta con un plan de pago aún sin entregar ya decidió la matrícula.\n          SELECT 1 FROM public.ventas_pos v\n            JOIN public.ventas_pos_lineas l ON l.venta_id = v.id\n            JOIN public.planes_tarifa pt ON pt.id = l.referencia_id\n           WHERE v.studio_id = p_studio_id AND v.socio_id = p_socio_id AND v.id <> p_venta_id\n             AND v.estado IN (\'PAGADA\', \'PENDIENTE_PAGO\') AND l.tipo = \'PLAN\' AND l.suscripcion_id IS NULL\n             AND NOT pt.es_prueba AND pt.tipo <> \'PUNTUAL\'\n        ) THEN\n';
  v_veces int;
begin
  v_def := pg_get_functiondef(f);
  if position('CUOTA_YA_ACTIVA' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_cuota, ''))) / length(c_cuota);
  if v_veces <> 1 then raise exception 'parche de registrar_venta_pos (cuota): se esperaba 1 coincidencia y hay %', v_veces; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_mat, ''))) / length(c_mat);
  if v_veces <> 1 then raise exception 'parche de registrar_venta_pos (matrícula): se esperaba 1 coincidencia y hay %', v_veces; end if;
  execute replace(replace(v_def, c_cuota, c_cuota_nuevo), c_mat, c_mat_nuevo);
end $$;

do $verifica$
declare
  r constant regprocedure := 'public.registrar_venta_pos(text,text,text,jsonb,text,numeric,text,text,text,uuid,text,numeric,text,text,text,numeric,boolean)'::regprocedure;
  d constant regprocedure := 'public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure;
begin
  if position('CUOTA_YA_ACTIVA' in pg_get_functiondef(r)) = 0 or position('PERIODO_YA_PAGADO' in pg_get_functiondef(r)) = 0 then
    raise exception 'registrar_venta_pos sin las reglas de cuota del panel';
  end if;
  if position('una venta en la' in pg_get_functiondef(r)) = 0 then
    raise exception 'registrar_venta_pos sin candado sobre la clienta';
  end if;
  if has_function_privilege('anon', r, 'EXECUTE') or has_function_privilege('authenticated', r, 'EXECUTE')
     or not has_function_privilege('service_role', r, 'EXECUTE') then
    raise exception 'registrar_venta_pos con permisos cambiados';
  end if;
  if position('la cuota es una cortesía' in pg_get_functiondef(d)) = 0 then
    raise exception 'cambiar_cuota_con_diferencia sigue aceptando cortesías';
  end if;
  if has_function_privilege('anon', d, 'EXECUTE') or has_function_privilege('authenticated', d, 'EXECUTE')
     or not has_function_privilege('service_role', d, 'EXECUTE') then
    raise exception 'cambiar_cuota_con_diferencia con permisos cambiados';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'suscripciones'
              and permissive = 'PERMISSIVE' and cmd in ('INSERT', 'ALL')
              and ('authenticated' = any(roles) or 'public' = any(roles))) then
    raise exception 'el personal todavía puede insertar suscripciones con su JWT';
  end if;
  if position('Cupo y capacidad como el alta' in pg_get_functiondef(d)) = 0 then
    raise exception 'cambiar_cuota_con_diferencia sin cupo ni capacidad';
  end if;
  if has_function_privilege('authenticated', 'public.reactivar_suscripcion(text, text, date, jsonb, text, boolean, boolean, numeric, jsonb)'::regprocedure, 'EXECUTE')
     or has_function_privilege('authenticated', 'public.periodo_cuota_anterior(text, text, text, date)'::regprocedure, 'EXECUTE') then
    raise exception 'reactivar_suscripcion o periodo_cuota_anterior ejecutable desde el cliente';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_suscripciones_panel_limites'
                   and tgrelid = 'public.suscripciones'::regclass) then
    raise exception 'falta el trigger de límites del panel sobre suscripciones';
  end if;
  if position('Candados en el mismo orden que `asignar_plan_completo`' in pg_get_functiondef(d)) = 0 then
    raise exception 'cambiar_cuota_con_diferencia sin el orden de candados';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_suscripciones_una_cuota'
                   and tgrelid = 'public.suscripciones'::regclass and tgdeferrable and tginitdeferred) then
    raise exception 'falta la garantía diferida de una sola cuota mensual';
  end if;
  if has_function_privilege('authenticated', 'public.tarifa_altas_soltar_entrega_rechazada(text, text)'::regprocedure, 'EXECUTE') then
    raise exception 'soltar entrega rechazada ejecutable desde el cliente';
  end if;
  if position('cuota_reserva_online' in pg_get_functiondef(r)) = 0 then
    raise exception 'registrar_venta_pos no respeta la compra online en curso';
  end if;
  if has_function_privilege('authenticated', 'public.tarifa_altas_reservar(text, text, text, timestamptz, uuid, text)'::regprocedure, 'EXECUTE')
     or has_function_privilege('authenticated', 'public.cuota_reserva_online(text, text, text)'::regprocedure, 'EXECUTE') then
    raise exception 'reserva de cuota ejecutable desde el cliente';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_suscripciones_cortesia_solo_servidor'
                   and tgrelid = 'public.suscripciones'::regclass) then
    raise exception 'falta el trigger de las cortesías';
  end if;
end
$verifica$;
