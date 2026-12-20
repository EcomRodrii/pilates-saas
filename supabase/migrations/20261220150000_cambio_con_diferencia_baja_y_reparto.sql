-- ─────────────────────────────────────────────────────────────────────────────
-- Cambiar de cuota cobrando la diferencia: conserva la baja con preaviso y no reinicia el saldo repartido
-- (19-dic-2026).
--
-- `cambiar_cuota_con_diferencia` (20261021175730) crea la cuota nueva heredando
-- `fecha_fin` y `baja_al_vencer`, pero las columnas del preaviso de baja
-- (20261218130000) llegaron después y no se copiaban:
--   · baja FUERA de plazo (`baja_al_vencer = false`, `baja_efectiva_en` posterior
--     a `fecha_fin`): la cuota nueva nacía sin baja y se renovaba para siempre;
--   · baja en plazo: se conservaba `baja_al_vencer`, pero se perdían la fecha
--     efectiva y cuándo se pidió (lo que enseña la ficha y cuenta la lista de espera).
-- Ahora la nueva hereda también `baja_efectiva_en` y `baja_solicitada_en`. El
-- trigger del preaviso es BEFORE UPDATE: un INSERT con esas columnas no lo dispara.
--
-- Y no se cambia una cuota con sesiones repartidas por actividad (la actual o la
-- nueva): el saldo se cuenta por cuota (`reservas.cuota_suscripcion_id`,
-- 20261217010000), así que la nueva empezaba con el contador a cero a mitad de
-- ciclo y regalaba las sesiones ya gastadas. Mismo criterio que
-- `cambiar_cuota_al_renovar`; para esas cuotas, «empezar un ciclo nuevo hoy».
--
-- Y no se cambia una CORTESÍA a una cuota de pago heredando su periodo: no pagaría
-- la matrícula y seguiría contando como «sin plan de pago». Se le asigna un plan.
--
-- Parche sobre la función VIVA, como 20261217100000: ancla exacta o falla entera;
-- si ya está aplicado, no hace nada. `create or replace` conserva los permisos (se
-- vuelven a comprobar al final).
-- ─────────────────────────────────────────────────────────────────────────────

do $$
declare
  v_def text;
  c_antes constant text := E'     sesiones_restantes, stripe_subscription_id, baja_al_vencer)\n  values\n    (v_nueva_id, p_studio_id, p_socio_id, p_plan_nuevo_id, \'ACTIVA\', p_hoy, v_actual.fecha_fin,\n     null, null, coalesce(v_actual.baja_al_vencer, false));';
  c_ahora constant text := E'     sesiones_restantes, stripe_subscription_id, baja_al_vencer, baja_efectiva_en, baja_solicitada_en)\n  values\n    (v_nueva_id, p_studio_id, p_socio_id, p_plan_nuevo_id, \'ACTIVA\', p_hoy, v_actual.fecha_fin,\n     null, null, coalesce(v_actual.baja_al_vencer, false), v_actual.baja_efectiva_en, v_actual.baja_solicitada_en);';
  v_veces int;
begin
  v_def := pg_get_functiondef('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure);
  if position('baja_efectiva_en' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de cambiar_cuota_con_diferencia (baja): se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;

do $$
declare
  v_def text;
  c_antes constant text := E'     or coalesce(v_plan.periodicidad_meses, 1) <> 1 then\n    raise exception \'plan nuevo no válido\' using errcode = \'P0001\';\n  end if;\n';
  c_ahora constant text := c_antes || E'  -- Sesiones repartidas: el saldo se cuenta por cuota y la nueva lo reiniciaría.\n  if v_plan.reparto_sesiones is not null\n     or exists (select 1 from public.planes_tarifa pa\n                 where pa.id = v_actual.plan_id and pa.studio_id = p_studio_id and pa.reparto_sesiones is not null) then\n    raise exception \'cuota con sesiones repartidas\' using errcode = \'P0001\';\n  end if;\n';
  v_veces int;
begin
  v_def := pg_get_functiondef('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure);
  if position('cuota con sesiones repartidas' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de cambiar_cuota_con_diferencia (reparto): se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;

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

do $verifica$
declare
  f constant regprocedure := 'public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure;
  v_def text := pg_get_functiondef(f);
begin
  if position('v_actual.baja_efectiva_en, v_actual.baja_solicitada_en' in v_def) = 0 then
    raise exception 'cambiar_cuota_con_diferencia sigue sin heredar la baja con preaviso';
  end if;
  if position('cuota con sesiones repartidas' in v_def) = 0 then
    raise exception 'cambiar_cuota_con_diferencia sigue aceptando cuotas con sesiones repartidas';
  end if;
  if position('la cuota es una cortesía' in v_def) = 0 then
    raise exception 'cambiar_cuota_con_diferencia sigue aceptando cortesías';
  end if;
  if position('tarifa_altas_exigir' in v_def) = 0 then
    raise exception 'cambiar_cuota_con_diferencia ha perdido la comprobación del cupo de altas';
  end if;
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
    raise exception 'cambiar_cuota_con_diferencia es ejecutable desde el cliente';
  end if;
  if not has_function_privilege('service_role', f, 'EXECUTE') then
    raise exception 'cambiar_cuota_con_diferencia no es ejecutable por service_role';
  end if;
end
$verifica$;
