-- Marca POSITIVA de las reservas que canceló el cierre del centro (festivo, puente, reforma).
--
-- Hasta ahora una reserva cancelada por el cierre quedaba CANCELADA con `cancelada_motivo` NULL: igual que la que la
-- alumna soltó ella misma. Sin una marca no se puede compensar solo a las primeras (el barrido semanal de
-- recuperaciones no podía distinguir «el centro cerró» de «ella canceló tarde y luego cerraron»).
--
-- La marca la pone un trigger y no `cancelar_reservas_de_sesion`: esa función se reescribe entera con cada cambio y un
-- `create or replace` con una ambigüedad de nombres se aplica en verde y deja el producto sin poder cancelar (ver
-- 20260906005059). Mismo mecanismo que `trg_marcar_cancelacion_tardia`.
--
-- Cuándo se marca: SOLO en la transición CONFIRMADA → CANCELADA, SOLO si la clase YA estaba cancelada por el cierre
-- (`sesiones.cancelada_motivo = 'cierre_centro'`) y SOLO si la reserva no traía otro motivo. El código marca la clase
-- ANTES de cancelar sus reservas (`cancelarSesionPorMinimoNoAlcanzado`), así que una reserva soltada por la alumna
-- antes del cierre —tardía o no— nunca recibe la marca.
--
-- NO hay backfill a propósito: las cancelaciones anteriores a esta migración son indistinguibles y el barrido no
-- concede nada por ellas (ante la duda, no se concede).

-- Si hay una transacción larga sobre `reservas`, mejor fallar y reintentar que dejar encoladas las reservas de todos.
set lock_timeout = '5s';

alter table public.reservas
  drop constraint if exists reservas_cancelada_motivo_valido;
alter table public.reservas
  add constraint reservas_cancelada_motivo_valido
  check (cancelada_motivo is null or cancelada_motivo in ('plaza_fija_retirada', 'cierre_centro'));

create or replace function public.marcar_reserva_cancelada_por_cierre()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  -- Solo una plaza CONFIRMADA que el cierre cancela: la lista de espera y lo pendiente de aprobar nunca ocuparon plaza
  -- (y una lista de espera importada, sin rastro de bono, parecería haberla tenido).
  if new.estado is distinct from 'CANCELADA' or old.estado is distinct from 'CONFIRMADA' then
    return new;
  end if;
  if new.cancelada_motivo is not null then
    return new;
  end if;
  if exists (
    select 1 from public.sesiones as ss
     where ss.id = new.sesion_id and ss.studio_id = new.studio_id
       and ss.cancelada is true and ss.cancelada_motivo = 'cierre_centro'
  ) then
    new.cancelada_motivo := 'cierre_centro';
  end if;
  return new;
end;
$$;

revoke all on function public.marcar_reserva_cancelada_por_cierre() from public, anon, authenticated;

drop trigger if exists trg_marcar_reserva_cancelada_por_cierre on public.reservas;
create trigger trg_marcar_reserva_cancelada_por_cierre
  before update on public.reservas
  for each row execute function public.marcar_reserva_cancelada_por_cierre();

comment on function public.marcar_reserva_cancelada_por_cierre() is
  'Marca reservas.cancelada_motivo = cierre_centro cuando la reserva pasa a CANCELADA en una clase ya cancelada por el cierre del centro. Ver 20261221220000.';

-- ── Verificación: el estado FINAL ────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_marcar_reserva_cancelada_por_cierre'
                   and tgrelid = 'public.reservas'::regclass and not tgisinternal) then
    raise exception 'falta trg_marcar_reserva_cancelada_por_cierre';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'reservas_cancelada_motivo_valido'
                   and pg_get_constraintdef(oid) like '%cierre_centro%') then
    raise exception 'reservas_cancelada_motivo_valido no admite cierre_centro';
  end if;
end $$;
