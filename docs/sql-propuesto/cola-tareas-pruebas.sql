-- Pruebas de cola-tareas.sql. Se ejecutan dentro de la transacción de cola-tareas-pruebas.sh y se deshacen.
do $$
declare t jsonb; v jsonb; f uuid; i uuid;
begin
  assert public.cola_proximo_en_s() is null, 'cola vacía debe dar NULL';
  assert not public.cola_hay_lista('v'), 'cola vacía: nada listo';

  assert public.cola_encolar('v', 'e1', '{"studioId":"e1"}'), 'encola';
  assert not public.cola_encolar('v', 'e1', '{}'), 'una viva por clave';
  assert public.cola_proximo_en_s() = 0 and public.cola_hay_lista('v'), 'lista ya';

  t := public.cola_reclamar('v', 3, 600); i := (t->>'id')::uuid; f := (t->>'ficha')::uuid;
  assert (t->>'intentos')::int = 1, 'primer intento';
  assert public.cola_reclamar('v', 3, 600) is null, 'no se reclama dos veces';
  assert public.cola_proximo_en_s() between 599 and 600 and not public.cola_hay_lista('v'), 'en curso: hasta que venza';

  assert public.cola_guardar_paso(i, f, 'uno', '{"v":1}', 600), 'guarda el paso';
  assert public.cola_guardar_paso(i, f, 'sin', '{}', 600), 'un paso sin resultado';
  assert not public.cola_guardar_paso(i, gen_random_uuid(), 'x', '{}', 600), 'ficha ajena no escribe';

  assert public.cola_soltar(i, f, 30, true, false, 'paso_fallido'), 'a reintentar';
  assert not public.cola_hay_lista('v') and public.cola_proximo_en_s() between 29 and 30, 'espera';
  update public.cola_tareas set disponible_en = now() where id = i;
  t := public.cola_reclamar('v', 3, 600); f := (t->>'ficha')::uuid; v := t->'pasos';
  assert v->'uno'->>'v' = '1' and v->'sin' is not null, 'los pasos vuelven';
  assert (t->>'intentos')::int = 2, 'gastó un intento';

  update public.cola_tareas set reclamada_hasta = now() where id = i;
  assert public.cola_hay_lista('v'), 'plazo vencido: la despierta el cron';
  t := public.cola_reclamar('v', 3, 600);
  assert not public.cola_completar(i, f), 'la ficha vieja ya no completa';
  f := (t->>'ficha')::uuid;
  assert public.cola_completar(i, f), 'completa';
  assert (select carga = '{}' and pasos = '{}' from public.cola_tareas where id = i), 'no quedan datos';
  assert public.cola_proximo_en_s() is null, 'sin vivas, NULL';
  assert public.cola_encolar('v', 'e1', '{}'), 'la misma clave vuelve a caber';

  for n in 2..5 loop perform public.cola_encolar('v', 'e' || n, '{}'); end loop;
  for n in 1..3 loop assert public.cola_reclamar('v', 3, 600) is not null, 'caben 3'; end loop;
  assert public.cola_reclamar('v', 3, 600) is null, 'no más de 3 en curso';

  t := public.cola_encolar('w', 'e1', '{}')::text::jsonb;
  t := public.cola_reclamar('w', 3, 600); i := (t->>'id')::uuid; f := (t->>'ficha')::uuid;
  assert public.cola_soltar(i, f, 0, false, true, 'por_conciliar'), 'queda por conciliar';
  assert (select estado = 'muerta' and codigo_error = 'por_conciliar' and carga is not null from public.cola_tareas where id = i), 'se conserva';

  assert not has_function_privilege('anon', 'public.cola_reclamar(text,int,int)', 'execute')
     and not has_function_privilege('authenticated', 'public.cola_encolar(text,text,jsonb)', 'execute')
     and not has_table_privilege('authenticated', 'public.cola_tareas', 'select'), 'solo service_role';
end $$;

-- Supresión y caducidad. Necesita cola-tareas-supresion.sql y la tabla socios mínima.
do $$
declare t jsonb; i uuid; f uuid; m uuid; r public.cola_tareas;
  lista jsonb := '{"v":{"lista":[{"socio_id":"a1"},{"socio_id":"b2"}],"conAviso":["a1","b2"]}}';
begin
  insert into public.socios values ('a1','s1',null), ('b2','s1',null);
  insert into public.cola_tareas (tipo, clave, carga, pasos, estado, codigo_error, creada_en)
  values ('x','muerta','{"studioId":"s1"}', jsonb_build_object('pedir-c', lista, 'valorar-c-a1', '{"v":1}'::jsonb), 'muerta', 'paso_fallido', now() - interval '8 days')
  returning id into m;
  perform public.cola_encolar('x', 'viva', '{"studioId":"s1"}');
  t := public.cola_reclamar('x', 3, 600); i := (t->>'id')::uuid; f := (t->>'ficha')::uuid;

  update public.socios set borrado_en = now() where id = 'a1';

  select * into r from public.cola_tareas where id = m;
  assert r.pasos::text not like '%a1%' and r.pasos::text like '%b2%', 'muerta: se va ella, no las demás';
  assert r.minimizada_en is not null and r.codigo_error = 'paso_fallido' and r.estado = 'muerta', 'queda el rastro';
  -- La que se ejecutaba aún no la mencionaba: igualmente no puede guardarla ya.
  assert not public.cola_guardar_paso(i, f, 'pedir-c', lista, 600), 'la ficha retirada no escribe';
  assert not public.cola_completar(i, f), 'ni completa';
  assert public.cola_reclamar('x', 3, 600) is null, 'no se retoma hasta vencer el plazo';

  update public.cola_tareas set retener_hasta = now() + interval '1 day', retener_motivo = 'incidencia' where id = m;
  assert public.cola_caducar('x', 7) = 0, 'con excepción no caduca';
  delete from public.socios where id = 'b2';
  assert (select pasos::text not like '%b2%' from public.cola_tareas where id = m), 'la excepción no frena la supresión';
  update public.cola_tareas set retener_hasta = now() - interval '1 second' where id = m;
  assert public.cola_caducar('x', 7) = 1, 'vencida la excepción, caduca solo la vieja';
  select * into r from public.cola_tareas where id = m;
  assert r.carga = '{}' and r.pasos = '{}' and r.clave = m::text and r.estado = 'muerta' and r.codigo_error = 'paso_fallido', 'sin datos, con rastro';
  begin
    update public.cola_tareas set estado = 'pendiente' where id = m;
    assert false, 'una caducada no puede reactivarse';
  exception when check_violation then null;
  end;
  begin
    perform public.cola_caducar('x', 1);
    assert false, 'menos de 2 días no vale';
  exception when raise_exception then null;
  end;
  assert not has_function_privilege('authenticated', 'public.cola_olvidar_socias(text,text[])', 'execute')
     and not has_function_privilege('anon', 'public.cola_caducar(text,int)', 'execute'), 'solo service_role';
end $$;

-- Constancias de envío y recuentos al caducar.
do $$
declare p jsonb; m uuid;
begin
  insert into public.socios values ('c3','s2',null), ('d4','s2',null);
  insert into public.webhook_events (id) values ('valoracion:ses:c3'), ('valoracion:ses:d4'), ('evt_stripe');
  update public.socios set borrado_en = now() where id = 'c3';
  assert (select array_agg(id order by id) from public.webhook_events) = array['evt_stripe','valoracion:ses:d4'], 'se van solo las suyas';
  insert into public.webhook_events (id) values ('valoracion:otra:c3'), ('valoracion:ses:nadie'), ('evt_otro');
  assert (select count(*) from public.webhook_events) = 3, 'no reaparece; lo demás entra';

  p := '{"clases-terminadas":{"v":[{},{},{}]},
         "pedir-c":{"v":{"lista":[{"socio_id":"d4","tieneEmail":true},{"socio_id":"e5","tieneEmail":true},{"socio_id":"f6","tieneEmail":true},{"socio_id":"g7","tieneEmail":true},{"socio_id":"h8","tieneEmail":false}]}},
         "valorar-inapp-c":{"v":{"conAviso":["g7"]}},
         "valorar-c-d4":{"v":1}, "valorar-c-e5":{"v":2}}';
  insert into public.cola_tareas (tipo, clave, carga, pasos, estado, codigo_error, creada_en)
  values ('y','s2','{"studioId":"s2"}', p, 'muerta', 'paso_fallido', now() - interval '8 days'),
         ('y','s3','{"studioId":"s3"}', '{}', 'pendiente', null, now() - interval '8 days');
  assert public.cola_caducar('y', 7) = 2, 'caducan las dos';
  select id into m from public.cola_tareas where tipo = 'y' and codigo_error = 'paso_fallido';
  assert (select recuento from public.cola_tareas where id = m) =
    '{"clases_sin_preparar":2,"enviados":1,"por_conciliar":1,"no_enviados":0,"sin_resultado":1,"sin_empezar":0,"pendientes":4}'::jsonb, 'recuento';
  assert (select recuento ->> 'pendientes' from public.cola_tareas where tipo = 'y' and id <> m) = '1', 'la que no empezó cuenta';
  assert not exists (select 1 from public.cola_tareas where tipo = 'y' and (carga <> '{}' or pasos <> '{}' or recuento::text ~ 's2|d4')), 'solo números';
end $$;
