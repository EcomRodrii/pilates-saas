-- Comprobación rápida de permisos tras aplicar `conservacion.sql`. El comportamiento (dos estudios, segregación,
-- cierre) está en `supabase/tests/conservacion-propuesta.test.ts`. Todo dentro de una transacción que se deshace.
begin;
do $$
declare r text;
begin
  -- Nadie del navegador lee ni escribe las tablas nuevas.
  foreach r in array array['anon', 'authenticated'] loop
    assert not has_table_privilege(r, 'public.conservacion_politicas', 'select, insert, update, delete'), r;
    assert not has_table_privilege(r, 'public.conservacion_retenciones', 'select, insert, update, delete'), r;
    assert not has_table_privilege(r, 'public.conservacion_constancias', 'select, insert, update, delete'), r;
    assert not has_function_privilege(r, 'public.registrar_cierre_solicitud(text,text,uuid,text,timestamptz,text)', 'execute'), r;
    assert not has_function_privilege(r, 'public.aprobar_acceso_bloqueado(uuid,uuid,text)', 'execute'), r;
    assert not has_function_privilege(r, 'public.registrar_cierre_saas(uuid,uuid,text)', 'execute'), r;
    assert not has_function_privilege(r, 'public.es_equipo_tentare(uuid)', 'execute'), r;
  end loop;
  foreach r in array array['anon', 'authenticated'] loop
    assert not has_table_privilege(r, 'public.conservacion_bloqueos', 'select, insert, update, delete'), r;
    assert not has_table_privilege(r, 'public.conservacion_accesos', 'select, insert, update, delete'), r;
    assert not has_table_privilege(r, 'public.conservacion_autorizaciones', 'select, insert, update, delete'), r;
    assert not has_table_privilege(r, 'public.conservacion_solicitudes_saas', 'select, insert, update, delete'), r;
    assert not has_table_privilege(r, 'public.conservacion_excepciones_terceros', 'select, insert, update, delete'), r;
    assert not has_function_privilege(r, 'public.aprobar_excepcion_terceros(uuid,uuid,text)', 'execute'), r;
    assert not has_function_privilege(r, 'public.excepcion_terceros_vigente(text,text,boolean)', 'execute'), r;
  end loop;
  assert not has_table_privilege('service_role', 'public.conservacion_accesos', 'insert, update, delete');
  assert not has_table_privilege('service_role', 'public.conservacion_autorizaciones', 'insert, update, delete');
  assert not has_table_privilege('service_role', 'public.conservacion_bloqueos', 'insert, update, delete');
  assert not has_table_privilege('service_role', 'public.conservacion_solicitudes_saas', 'insert, update, delete');
  assert not has_table_privilege('service_role', 'public.conservacion_excepciones_terceros', 'insert, update, delete');
  foreach r in array array['anon', 'authenticated'] loop
    assert not has_function_privilege(r, 'public.conservacion_bloquear_de(text,text,text[],uuid)', 'execute'), r;
  end loop;
  -- Nadie puede borrar: no hay purga.
  assert not has_table_privilege('service_role', 'public.conservacion_constancias', 'update, delete');
  assert not has_table_privilege('service_role', 'public.conservacion_retenciones', 'delete');
  -- Borrar una ficha no arrastra constancias.
  assert not exists (select 1 from pg_constraint where conrelid = 'public.conservacion_constancias'::regclass and contype = 'f');
end $$;
rollback;
