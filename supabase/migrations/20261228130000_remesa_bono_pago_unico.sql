-- La renovación de un bono de pago único no pasa a «En el banco», aunque la pantalla sea antigua o alguien se la salte: la base no
-- recarga ese bono, así que sería cobrar sin dar nada. El fichero SEPA solo lleva los recibos que ESE cambio de estado devuelve
-- marcados (`prepararRemesa`), y por eso la barrera va ahí.
--
-- ⚠️ CONTRATO. Mandar uno solo de estos recibos da el error `BONO_DE_PAGO_UNICO` y no se marca NINGUNO de los que iban con él: es un
-- único UPDATE. Las cuotas se quedan PENDIENTE y no sale fichero. La pantalla puede repetir UNA vez, y solo con el rechazo confirmado,
-- cero filas marcadas y ningún fichero; con cualquier duda, conciliación.
-- Marcha atrás: supabase/verificacion/bonos-combinados/revertir-remesa.sql
set lock_timeout = '5s';

-- La misma regla que `esDePagoUnico` (lib/bolsas.ts). `for share`: si a la vez se está convirtiendo la tarifa, espera y mira la nueva.
create function public.suscripcion_de_pago_unico(p_studio_id text, p_suscripcion_id text) returns boolean
language sql volatile security definer set search_path to '' as $$
  select s.bolsas is not null or coalesce((
           select p.reparto_sesiones is not null from public.planes_tarifa as p
            where p.id = s.plan_id and p.studio_id = s.studio_id and p.tipo = 'BONO' for share), false)
    from public.suscripciones as s where s.id = p_suscripcion_id and s.studio_id = p_studio_id;
$$;
revoke all on function public.suscripcion_de_pago_unico(text, text) from public, anon, authenticated;

-- P0001: la API contesta 400 con `code`, `message` = BONO_DE_PAGO_UNICO y `details` = el recibo que lo paró.
create function public.recibos_pago_unico_trg() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if public.suscripcion_de_pago_unico(new.studio_id, new.suscripcion_id) is true then
    raise exception 'BONO_DE_PAGO_UNICO' using errcode = 'P0001', detail = 'recibo=' || new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.recibos_pago_unico_trg() from public, anon, authenticated;

-- Solo la ENTRADA en el banco, y solo si es una renovación sin cobro de Stripe. No mira:
--   · lo que ya está en el banco (conciliarlo como cobrado o devuelto, o deshacer la remesa);
--   · un cobrado que se corrige y vuelve a «En el banco»;
--   · SEPA por Stripe, efectivo, transferencia, reembolsos ni entregas.
create trigger trg_recibos_pago_unico_al_banco before update of estado on public.recibos
  for each row when (
    new.es_renovacion and new.suscripcion_id is not null
    and new.estado = 'EN_CURSO' and old.estado not in ('EN_CURSO', 'COBRADO')
    and new.stripe_payment_intent_id is null and new.checkout_session_id is null and new.cobro_mostrador_pi is null
  ) execute function public.recibos_pago_unico_trg();

-- Crear el recibo: solo desde el navegador. El servidor ya lo rechaza en `renovar-plan`, y restaurar una copia inserta recibos con
-- su mismo rol: un error aquí tiraría la restauración entera. Uno restaurado así tampoco llega al banco, por el disparador de arriba.
create trigger trg_recibos_pago_unico_al_crear before insert on public.recibos
  for each row when (
    new.es_renovacion and new.suscripcion_id is not null
    and coalesce(auth.role(), '') in ('authenticated', 'anon')
  ) execute function public.recibos_pago_unico_trg();
