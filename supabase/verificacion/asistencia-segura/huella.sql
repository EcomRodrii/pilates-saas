-- Huella de lo que toca 20261221130000 (asistencia segura): triggers de `reservas`, las funciones de asistencia,
-- penalización y créditos, y sus columnas. SOLO LECTURA: sirve igual en el Supabase local desechable que en
-- producción, para comprobar que el ensayo corre sobre el esquema real y, tras aplicar, que quedó lo ensayado.
-- Las funciones salen con el md5 de su texto completo; `auditar_cambio_dinero`, `api_registrar_evento` y
-- `vincular_cuota_reparto` difieren entre el repo y producción SOLO en comentarios (comprobado el 21-dic-2026
-- quitando comentarios y espacios: md5 idéntico).
select 'trigger' as tipo, t.tgname as nombre, md5(pg_get_triggerdef(t.oid)) as huella, md5(pg_get_functiondef(p.oid)) as huella_funcion
  from pg_trigger t join pg_proc p on p.oid = t.tgfoid
 where t.tgrelid = 'public.reservas'::regclass and not t.tgisinternal
union all
select 'funcion', p.proname, md5(pg_get_functiondef(p.oid)), array_to_string(p.proacl::text[], ' ')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('trg_reservas_asistencia_origen','trigger_detectar_penalizacion_no_show','reservas_retirar_creditos_asistencia','otorgar_credito_disparador','member_credits_deuda','auditar_cambio_dinero')
union all
select 'columna', table_name || '.' || column_name, md5(data_type || coalesce(column_default,'') || is_nullable), null
  from information_schema.columns
 where table_schema = 'public' and ((table_name = 'reservas' and column_name like 'asistencia%') or (table_name = 'studios' and column_name in ('penalizar_no_show_automatico','penalizacion_aplica_no_show','penalizacion_importe_eur','requiere_checkin_qr')))
order by 1, 2;
