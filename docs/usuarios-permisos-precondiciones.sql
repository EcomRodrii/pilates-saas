-- Precondiciones de 20261222160000_usuarios_y_permisos.sql. SOLO LECTURA y agregadas: ningún dato
-- personal ni fila suelta. Se ejecuta justo antes de aplicar; el resultado no se copia al repositorio.
set transaction read only;
with f as (
  select p.proname, p.prosrc, pg_get_functiondef(p.oid) d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('rankear_candidatas', 'anonimizar_instructor', 'purgar_estudio_vencido')
), anclas(fn, a) as (values
  ('rankear_candidatas', 'AND i.activo = true'),
  ('anonimizar_instructor', 'i.activo, i.auth_user_id'),
  ('anonimizar_instructor', 'v_uid := coalesce(v_ficha.auth_user_id,'),
  ('anonimizar_instructor', 'telefono = null, auth_user_id = null,'),
  ('purgar_estudio_vencido', 'telefono = null, auth_user_id = null,')
)
select json_build_object(
  -- las dos deben dar 0
  'columnas_nuevas', (select count(*) from information_schema.columns where table_schema = 'public'
      and table_name = 'instructores' and column_name in ('da_clases', 'acceso_bloqueado', 'cuenta_bloqueada', 'enlace_caducado')),
  'funciones_nuevas', (select count(*) from pg_proc where proname in
      ('usuarios_cambiar_acceso', 'usuarios_transferir_propiedad', 'instructores_guardia_acceso')),
  -- cinco filas, todas con veces = 1
  'anclas', (select json_agg(json_build_object('fn', a.fn, 'veces', (length(f.d) - length(replace(f.d, a.a, ''))) / length(a.a)))
      from anclas a join f on f.proname = a.fn),
  'huellas', (select json_agg(json_build_object('fn', proname, 'md5', md5(prosrc))) from f),
  -- guardar: debe salir igual después de aplicar
  'equipo_por_rol', (select json_agg(t) from (select rol::text, activo, auth_user_id is not null as con_usuario, count(*) n
      from public.instructores group by 1, 2, 3 order by 1, 2, 3) t),
  'estudios_sin_duena', (select count(*) from public.studios where owner_auth_user_id is null)
) as precondiciones;
