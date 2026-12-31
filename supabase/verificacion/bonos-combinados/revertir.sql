-- Deshace 20261228120000_bonos_combinados y deja la base como estaba. Solo si NADIE ha usado los bonos combinados: con una
-- compra o una tarifa de ese tipo se para sin tocar nada (sin sus bolsas, esa compra valdría para cualquier actividad).
--
-- Con compras hechas, la marcha atrás es otra, y no pierde ninguna ni toca las tarifas: apagarlos, que cierra su venta.
--   update public.studios set bonos_combinados_activo = false where bonos_combinados_activo;
-- Si ya se había aplicado 20261231020000, los nuevos nacen encendidos: antes que ese update, o que este fichero, revertir-encendido.sql.
--
-- ⚠️ ORDEN: antes se vuelve al código anterior (el nuevo pide `suscripciones.bolsas` por su nombre). Los tres ficheros en UNA
-- transacción: si este se para porque hay compras, la venta sigue cerrada. Con las guardias aún puestas, también se para.
--   psql -1 -v ON_ERROR_STOP=1 -f revertir-venta.sql -f revertir-remesa.sql -f revertir.sql
-- Quita los parches de las definiciones VIVAS, así que no pisa lo que haya cambiado después. Para comprobarlo:
-- la foto de `foto-esquema.sql` de antes de aplicar la migración y la de después de revertir tienen que ser idénticas.
set lock_timeout = '5s';

do $orden$
begin
  if to_regprocedure('public.estado_venta_tarifa(text,text)') is not null
     or to_regprocedure('public.suscripcion_de_pago_unico(text,text)') is not null then
    raise exception 'ORDEN: antes, revertir-venta.sql y revertir-remesa.sql';
  end if;
end
$orden$;

lock table public.planes_tarifa, public.suscripciones, public.reservas in share row exclusive mode;

do $guarda$
declare
  v_compras int;
  v_tarifas int;
  v_reservas int;
begin
  select count(*) into v_compras from public.suscripciones where bolsas is not null;
  select count(*) into v_tarifas from public.planes_tarifa where tipo = 'BONO' and reparto_sesiones is not null;
  -- Sin su marca, cancelar una clase pagada con un combinado le daría la sesión al ciclo normal que vino después.
  select count(*) into v_reservas from public.reservas where bono_grupo_id is not null;
  if v_compras + v_tarifas + v_reservas > 0 then
    raise exception 'BONOS_COMBINADOS_EN_USO: % compras, % tarifas y % reservas. Apágalos en vez de revertir.', v_compras, v_tarifas, v_reservas;
  end if;
end
$guarda$;

drop trigger trg_reservas_bolsa_solo_servidor on public.reservas;
drop trigger trg_suscripciones_bolsas on public.suscripciones;
drop trigger trg_planes_tarifa_bono_combinado on public.planes_tarifa;

do $rev$
declare
  v record;
  v_def text;
  v_firma text;
  v_n int;
  c_dia constant text := ', \(v_inicio at time zone ''Europe/Madrid''\)::date\)';
begin
  for v in
    select * from (values
      (101, 'public.evaluar_reserva(text,text,text,jsonb)', '(public\.bono_de_respaldo\([^()]*)' || c_dia, '\1)', 6),
      (102, 'public.evaluar_reserva(text,text,text,jsonb)', '(public\.elegir_bono_consumible\([^()]*), p_dia_clase =>' || substr(c_dia, 2), '\1)', 1),
      (103, 'public.evaluar_reserva(text,text,text,jsonb)', '(public\.socio_tiene_entitlement_activo\([^()]*, public\.hoy_estudio\(\))' || c_dia, '\1)', 1),
      (111, 'public.resolver_reserva_pendiente(text,text,boolean)', '(public\.bono_de_respaldo\([^()]*)' || c_dia, '\1)', 3),
      (112, 'public.resolver_reserva_pendiente(text,text,boolean)', '(public\.elegir_bono_consumible\([^()]*), p_dia_clase =>' || substr(c_dia, 2), '\1)', 1),
      (113, 'public.resolver_reserva_pendiente(text,text,boolean)', '(public\.socio_tiene_entitlement_activo\([^()]*, public\.hoy_estudio\(\))' || c_dia, '\1)', 1),
      (121, 'public.promocionar_siguiente_espera(text,text,integer)', '(public\.bono_de_respaldo\([^()]*)' || c_dia, '\1)', 4),
      (122, 'public.promocionar_siguiente_espera(text,text,integer)', '(public\.elegir_bono_consumible\([^()]*), p_dia_clase =>' || substr(c_dia, 2), '\1)', 1),
      (123, 'public.promocionar_siguiente_espera(text,text,integer)', '(public\.socio_tiene_entitlement_activo\([^()]*, public\.hoy_estudio\(\))' || c_dia, '\1)', 1),
      (131, 'public.aceptar_oferta_lista_espera(text,text,text)', '(public\.bono_de_respaldo\([^()]*)' || c_dia, '\1)', 3),
      (132, 'public.aceptar_oferta_lista_espera(text,text,text)', '(public\.elegir_bono_consumible\([^()]*), p_dia_clase =>' || substr(c_dia, 2), '\1)', 1),
      (133, 'public.aceptar_oferta_lista_espera(text,text,text)', '(public\.socio_tiene_entitlement_activo\([^()]*, public\.hoy_estudio\(\))' || c_dia, '\1)', 1),
      (141, 'public.calcular_excede_limite_semanal(text,text,text,timestamptz)', '(public\.bono_de_respaldo\([^()]*), \(p_inicio at time zone ''Europe/Madrid''\)::date\)', '\1)', 1),
      (151, 'public.reservar_plaza(text,text,text,text,boolean,boolean,text,boolean,boolean,text,text)',
        '(public\.elegir_bono_consumible\([^()]*), p_dia_clase => \(select \(ss\.inicio at time zone ''Europe/Madrid''\)::date from public\.sesiones as ss where ss\.id = p_sesion_id\)\)', '\1)', 1),
      (201, 'public.vincular_cuota_reparto()', '(public\.bono_de_respaldo\([^()]*)' || c_dia, '\1)', 1),
      (202, 'public.vincular_cuota_reparto()', 'and p\.tipo = ''MENSUAL'' and p\.reparto_sesiones is not null(\s+\) then)', 'and p.reparto_sesiones is not null\1', 1),
      (203, 'public.capacidad_sesiones(text,date,date)', '(and s\.fecha_fin is not null) and p\.tipo = ''MENSUAL''(\s+and exists \(select 1 from jsonb_array_elements\(p\.reparto_sesiones\))', '\1\2', 1),
      (204, 'public.conservar_periodo_de_cuota()', 'and p\.tipo = ''MENSUAL'' and p\.reparto_sesiones is not null', 'and p.reparto_sesiones is not null', 1),
      (301, 'public.consumir_bono_interno(text,text,text)', '\n  v_bolsas jsonb;\n  v_bolsa text;\n  v_fin_bono date;', '', 1),
      (302, 'public.consumir_bono_interno(text,text,text)', 'select s\.plan_id, s\.socio_id, s\.bolsas, s\.fecha_fin into v_plan_id, v_sus_socio_id, v_bolsas, v_fin_bono', 'select s.plan_id, s.socio_id into v_plan_id, v_sus_socio_id', 1),
      (303, 'public.consumir_bono_interno(text,text,text)', 'if v_bolsas is not null then\n    v_bolsa := .*?\n    end if;\n  elsif v_acotado', 'if v_acotado', 1),
      (304, 'public.consumir_bono_interno(text,text,text)', ',\n         bolsas = public\.bolsas_mover\(s\.bolsas, v_bolsa, -1\)', '', 1),
      (305, 'public.consumir_bono_interno(text,text,text)', '\n     and \(s\.bolsas is null or public\.bolsa_admite\(s\.bolsas, v_bolsa, -1\)\)', '', 1),
      (306, 'public.consumir_bono_interno(text,text,text)', '\n         bono_grupo_id = v_bolsa,', '', 1),
      (307, 'public.consumir_bono_interno(text,text,text)', '\n    if v_bolsas is not null then\n      raise exception ''SIN_ENTITLEMENT'' using errcode = ''TE002'';\n    end if;', '', 1),
      (311, 'public.pagar_con_bono_de_respaldo()', '(v_saldo int;)\n  v_bolsa text;', '\1', 1),
      (312, 'public.pagar_con_bono_de_respaldo()', 'and case when s\.bolsas is null then (public\.plan_cubre_tipo_clase\(p\.id, v_tipo\))\n +else [^\n]* end;', 'and \1;', 1),
      (313, 'public.pagar_con_bono_de_respaldo()', '(public\.bono_de_respaldo\([^()]*)' || c_dia, '\1)', 1),
      (314, 'public.pagar_con_bono_de_respaldo()', ',\n         bolsas = public\.bolsas_mover\([^\n]*, -1\)', '', 1),
      (315, 'public.pagar_con_bono_de_respaldo()', '\n     and \(s\.bolsas is null or [^\n]*, -1\)\)', '', 1),
      (316, 'public.pagar_con_bono_de_respaldo()', 'returning s\.sesiones_restantes, public\.bolsa_de_actividad\(s\.bolsas, v_tipo\) into v_saldo, v_bolsa;', 'returning s.sesiones_restantes into v_saldo;', 1),
      (317, 'public.pagar_con_bono_de_respaldo()', '\n  new\.bono_grupo_id := v_bolsa;', '', 1),
      (321, 'public.devolver_sesion_bono_por_reserva(text,text)', '\n  v_bolsa text;', '', 1),
      (322, 'public.devolver_sesion_bono_por_reserva(text,text)', 'returning r\.bono_suscripcion_id, r\.bono_grupo_id into v_suscripcion_id, v_bolsa;', 'returning r.bono_suscripcion_id into v_suscripcion_id;', 1),
      (323, 'public.devolver_sesion_bono_por_reserva(text,text)', ',\n         bolsas = public\.bolsas_mover\(s\.bolsas, v_bolsa, 1\)', '', 1),
      (324, 'public.devolver_sesion_bono_por_reserva(text,text)', 'and case when s\.bolsas is null then v_bolsa is null and (\(p\.sesiones is null or s\.sesiones_restantes < p\.sesiones\)) else public\.bolsa_admite\(s\.bolsas, v_bolsa, 1\) end', 'and \1', 1),
      (331, 'public.devolver_sesion_bono(text,text)', 'and s\.bolsas is null\n     and', 'and', 1),
      (332, 'public.devolver_sesion_bono_legado_por_reserva(text,text,text)', 'and s\.bolsas is null\n     and', 'and', 1),
      (341, 'public.renovar_bono_idempotente(text,text,integer)', '\n  if exists \(select 1 from suscripciones as s left join planes_tarifa as p on .*?\n    return null;\n  end if;', '', 1),
      (342, 'public.reactivar_suscripcion(text,text,date,jsonb,text,boolean,boolean,numeric,jsonb)', '\n         bolsas = case when not v_ciclo_nuevo then bolsas\n[^\n]* end,', '', 1),
      (343, 'public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'COALESCE\(public\.bolsas_total\(s\.bolsas\), pt\.sesiones\)', 'pt.sesiones', 2),
      (344, 'public.revertir_compra_de_clase(text,text)', 'coalesce\(public\.bolsas_total\(s\.bolsas\), p\.sesiones\) into', 'p.sesiones into', 1),
      (345, 'public.reactivar_suscripcion(text,text,date,jsonb,text,boolean,boolean,numeric,jsonb)', '\n  if v_vigente and v_sus\.bolsas = ''\[\]''::jsonb then\n[^\n]*\n  end if;', '', 1),
      (351, 'public.ledger_suscripcion_saldo()', '\n         \|\| case when new\.bolsas is null then ''\{\}''::jsonb\n[^\n]* end\);', ');', 1)
    ) as t(orden, firma, patron, nuevo, veces)
    order by firma, orden
  loop
    -- Una función se escribe una sola vez, con todos sus parches ya quitados: a medias no compila.
    if v.firma is distinct from v_firma then
      if v_firma is not null then execute v_def; end if;
      v_firma := v.firma;
      v_def := pg_get_functiondef(v_firma::regprocedure);
    end if;
    select count(*) into v_n from regexp_matches(v_def, v.patron, 'g');
    if v_n <> v.veces then
      raise exception 'revertir bonos combinados, parche %: % no es la esperada (% veces, se esperaban %)', v.orden, v.firma, v_n, v.veces;
    end if;
    v_def := regexp_replace(v_def, v.patron, v.nuevo, 'g');
  end loop;
  execute v_def;
end
$rev$;

-- Las tres que ganaron un parámetro vuelven a tener el suyo de antes, con sus permisos.
drop function public.elegir_bono_consumible(text, text, text, date, date);
drop function public.bono_de_respaldo(text, text, text, date);
drop function public.socio_tiene_entitlement_activo(text, text, text, date, date);
create function public.elegir_bono_consumible(p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_hoy date DEFAULT hoy_estudio())
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    -- La mensual gana, y solo ante una clase concreta: sin saber de qué clase
    -- se habla no se afirma que la cuota la cubra (sería regalar la clase).
    when p_tipo_clase_id is not null and exists (
      select 1
        from public.suscripciones as s
        join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
       where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
         and p.tipo = 'MENSUAL'
         and (s.fecha_fin is null or s.fecha_fin >= p_hoy)
         and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
    ) then null
    else (
      select s.id
        from public.suscripciones as s
        join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
       where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
         and s.sesiones_restantes is not null and s.sesiones_restantes > 0
         and p.tipo in ('BONO', 'PUNTUAL')
         and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
         and (s.fecha_fin is null or s.fecha_fin >= p_hoy)
       -- Primero el bono ACOTADO a tipos de clase (el más específico), después el general; a
       -- igualdad, el que caduca antes; a igualdad, el id (determinista).
       order by case when exists (
                  select 1 from public.plan_tipos_clase as ptc
                   where ptc.plan_id = p.id and ptc.studio_id = s.studio_id
                ) then 0 else 1 end,
                coalesce(s.fecha_fin, '9999-12-31'::date),
                s.id collate "C"
       limit 1
    )
  end;
$function$;

create function public.bono_de_respaldo(p_studio_id text, p_socio_id text, p_tipo_clase_id text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select s.id
    from public.suscripciones as s
    join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
   where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
     and p_tipo_clase_id is not null
     and s.sesiones_restantes is not null and s.sesiones_restantes > 0
     and p.tipo in ('BONO', 'PUNTUAL')
     and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
     and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
   order by case when exists (
              select 1 from public.plan_tipos_clase as ptc where ptc.plan_id = p.id and ptc.studio_id = s.studio_id
            ) then 0 else 1 end,
            coalesce(s.fecha_fin, '9999-12-31'::date),
            s.id collate "C"
   limit 1;
$function$;

create function public.socio_tiene_entitlement_activo(p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_hoy date DEFAULT hoy_estudio())
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return exists (
    select 1
    from suscripciones s
    join planes_tarifa p on p.id = s.plan_id
    where s.studio_id = p_studio_id
      and s.socio_id = p_socio_id
      and s.estado = 'ACTIVA'
      and (s.fecha_fin is null or s.fecha_fin >= p_hoy)
      and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
      and (
        (p.tipo = 'MENSUAL')
        or (p.tipo in ('BONO', 'PUNTUAL') and coalesce(s.sesiones_restantes, 0) > 0)
      )
  );
end;
$function$;

revoke all on function public.elegir_bono_consumible(text, text, text, date), public.bono_de_respaldo(text, text, text),
  public.socio_tiene_entitlement_activo(text, text, text, date) from public, anon, authenticated;
grant execute on function public.elegir_bono_consumible(text, text, text, date), public.bono_de_respaldo(text, text, text),
  public.socio_tiene_entitlement_activo(text, text, text, date) to service_role;

alter table public.planes_tarifa drop constraint planes_tarifa_reparto_sesiones_check;
alter table public.planes_tarifa add constraint planes_tarifa_reparto_sesiones_check check (
  reparto_sesiones is null
  or (public.reparto_sesiones_valido(reparto_sesiones) and tipo = 'MENSUAL' and coalesce(periodicidad_meses::int, 1) = 1
      and limite_semanal is null and limite_mensual is null));
alter table public.suscripciones drop column bolsas;
alter table public.reservas drop column bono_grupo_id;
alter table public.studios drop column bonos_combinados_activo, drop column if exists bonos_combinados_en_todos;

drop function public.planes_tarifa_bono_combinado_trg(), public.suscripciones_bolsas_trg(), public.reservas_bolsa_solo_servidor_trg(),
  public.bono_paga_clase(jsonb, text, date, text, date, date), public.bolsas_movidas(jsonb, jsonb), public.bolsas_mover(jsonb, text, int),
  public.bolsa_admite(jsonb, text, int), public.bolsa_de_actividad(jsonb, text), public.bolsas_validas(jsonb),
  public.bolsas_desde(jsonb, boolean), public.bolsas_total(jsonb, text);
