-- ROOM 58 · Huella de DEFINICIONES (solo catálogo; no lee ninguna tabla de datos). Solo lectura.
-- Salida: una línea `HUELLA|tipo|objeto|md5` por objeto. Se ejecuta igual en la base desechable y en producción y
-- se comparan las líneas. Nada de aquí contiene datos de clientes: solo texto de definiciones y su md5.
with
funciones as (
  select 'funcion' t, p.oid::regprocedure::text n, md5(pg_get_functiondef(p.oid)) h,
         md5(coalesce(p.proacl::text, '')) acl
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('inicio_periodo_de_cuota','baja_preaviso_evaluar','baja_preaviso_programar','baja_preaviso_revocar',
       'suscripciones_baja_preaviso_trg','capacidad_demanda_de_cuota','capacidad_sesiones','capacidad_ventana',
       'capacidad_ventanas_de_alta','tarifa_altas_plazas_periodo_trg','capacidad_comprobar','capacidad_exigir',
       'tarifa_disponibilidad','tarifa_espera_apuntar','tarifa_espera_ofrecer','tarifa_espera_reclamar_aviso',
       'tarifa_espera_marcar_avisada','tarifa_espera_validar_compra','tarifa_espera_marcar_comprada',
       'tarifa_espera_trg_comprada','tarifa_espera_trg_liberacion','tarifa_altas_reservar','tarifa_altas_reservar_base',
       'capacidad_trg_bloqueo','capacidad_trg_candado')
),
triggers as (
  select 'trigger' t, c.relname || '.' || g.tgname n, md5(pg_get_triggerdef(g.oid)) h, '' acl
    from pg_trigger g join pg_class c on c.oid = g.tgrelid
   where not g.tgisinternal and c.relnamespace = 'public'::regnamespace
     and g.tgname in ('trg_suscripciones_baja_preaviso','trg_suscripciones_cap_0_candado','trg_suscripciones_cap_1_bloqueo',
       'trg_suscripciones_tarifa_espera','trg_suscripciones_tarifa_espera_comprada','trg_planes_tarifa_espera',
       'trg_tarifa_altas_plazas_periodo')
),
columnas as (
  select 'columna' t, table_name || '.' || column_name n,
         md5(data_type || '|' || is_nullable || '|' || coalesce(column_default, '')) h, '' acl
    from information_schema.columns
   where table_schema = 'public' and (
     (table_name = 'planes_tarifa' and column_name in ('baja_preaviso_dias','controla_capacidad')) or
     (table_name = 'suscripciones' and column_name in ('baja_efectiva_en','baja_solicitada_en')) or
     (table_name = 'tarifa_altas_plazas' and column_name in ('periodo_desde','periodo_hasta')) or
     table_name in ('tarifa_espera','capacidad_cuotas_config'))
),
restricciones as (
  select 'restriccion' t, c.conrelid::regclass::text || '.' || c.conname n, md5(pg_get_constraintdef(c.oid)) h, '' acl
    from pg_constraint c
   where c.connamespace = 'public'::regnamespace
     and (c.conname in ('planes_tarifa_baja_preaviso_dias_check','planes_tarifa_controla_capacidad_check')
          or c.conrelid in ('public.tarifa_espera'::regclass, 'public.capacidad_cuotas_config'::regclass))
),
indices as (
  select 'indice' t, indexname n, md5(indexdef) h, '' acl
    from pg_indexes where schemaname = 'public' and tablename in ('tarifa_espera','capacidad_cuotas_config')
),
politicas as (
  select 'politica' t, tablename || '.' || policyname n,
         md5(permissive || '|' || roles::text || '|' || cmd || '|' || coalesce(qual, '') || '|' || coalesce(with_check, '')) h, '' acl
    from pg_policies where schemaname = 'public' and tablename in ('tarifa_espera','capacidad_cuotas_config')
),
tablas as (
  select 'tabla_rls' t, relname n, md5(relrowsecurity::text || '|' || coalesce(relacl::text, '')) h, '' acl
    from pg_class where relnamespace = 'public'::regnamespace and relname in ('tarifa_espera','capacidad_cuotas_config')
)
select 'HUELLA|' || t || '|' || n || '|' || h || '|' || acl as linea
  from (select * from funciones union all select * from triggers union all select * from columnas
        union all select * from restricciones union all select * from indices union all select * from politicas
        union all select * from tablas) x
 order by t, n;
