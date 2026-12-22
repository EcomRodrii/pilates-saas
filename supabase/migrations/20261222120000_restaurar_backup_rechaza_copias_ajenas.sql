-- ─────────────────────────────────────────────────────────────────────────────
-- `restaurar_backup` v4: defensa en profundidad. ANTES de planificar, bloquear o escribir nada,
-- comprueba que la copia es de ESTE estudio y está bien formada; si no, la rechaza entera.
--
--   COPIA_SIN_METADATOS     `_meta.studio_id` ausente, mal formado o vacío.
--   COPIA_DE_OTRO_ESTUDIO   `_meta.studio_id` distinto del estudio a restaurar, o alguna fila de
--                           cualquier tabla con otro `studio_id`.
--   COPIA_INCONSISTENTE     una tabla presente que no es una lista, o una fila que no es un objeto
--                           o no trae `studio_id`.
--
-- Por qué: hasta la v3 el RPC se fiaba de quien lo llama. Una copia ajena (o una tabla `null`/`{}`)
-- no escribía filas de otro estudio (cada inserción filtra por `studio_id`), pero SÍ borraba las
-- tablas en modo «reemplazar» del estudio destino y no las reponía. Aquí se rechaza antes.
--
-- `_meta` lo pone el servidor a partir de la fila de `backups` (columna `studio_id`), nunca el
-- contenido de la copia (`restaurarSnapshot` descarta cualquier `_meta` que traiga el fichero).
-- La validación de filas no depende de `_meta`: una copia de otro estudio con `_meta` falsificado
-- también se rechaza por sus filas.
--
-- El resto es idéntico a la v3 (20261221190000). Misma firma, mismos privilegios. La restauración
-- sigue DESACTIVADA (RESTAURACION_DISPONIBLE=false) y esta migración NO la reactiva.
-- ─────────────────────────────────────────────────────────────────────────────

drop function if exists public.restaurar_backup(text, jsonb);

create function public.restaurar_backup(p_studio_id text, p_snapshot jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  -- Mismo orden que BACKUP_TABLES (lib/engines/backup-engine.ts): dependencias
  -- primero. El test compara las dos listas.
  c_tablas constant text[] := array[
    'socios', 'planes_tarifa', 'suscripciones', 'salas', 'spots', 'tipos_clase',
    'instructores', 'sesiones', 'reservas', 'recibos', 'facturas', 'citas',
    'productos_pos', 'ventas_pos', 'campanas', 'automatizaciones', 'automation_rules',
    'automation_logs', 'codigos_descuento', 'actividad_reciente', 'mensajes_equipo',
    'notificaciones', 'videos_on_demand', 'posts_comunidad', 'notas_internas',
    'notas_progreso', 'integraciones', 'preferencias_socio',
    'reward_rules', 'reward_actions', 'reward_history', 'credit_transactions',
    'member_credits', 'reward_catalog', 'reward_redemptions',
    'achievement_definitions', 'achievement_progress', 'achievement_history',
    'level_definitions', 'challenge_definitions', 'challenge_progress', 'challenge_history',
    'dashboard_charts', 'soporte_solicitudes'
  ];
  c_fiscales constant text[] := array['recibos', 'facturas', 'ventas_pos'];
  c_actualizar constant text[] := array['socios'];
  c_socios_no_vuelven_atras constant text[] := array[
    'id', 'studio_id', 'email', 'usuario', 'auth_user_id', 'borrado_en',
    'stripe_customer_id', 'stripe_payment_method_id', 'sepa_mandate_id', 'sepa_payment_method_id',
    'tarjeta_marca', 'tarjeta_ultimos4', 'tarjeta_exp_mes', 'tarjeta_exp_anio', 'metodo_pago_preferido',
    'aceptacion_fecha', 'aceptacion_firma', 'aceptacion_version', 'aceptacion_origen', 'aceptacion_por',
    'consentimiento_salud_fecha', 'consentimiento_salud_registrado_por',
    'consentimiento_salud_revocado_en', 'consentimiento_salud_texto',
    'consentimiento_marketing_en', 'consentimiento_marketing_texto', 'consentimiento_marketing_por',
    -- De PRs posteriores; aún pueden no existir. Esta lista solo se usa para
    -- EXCLUIR filas de pg_attribute del SET (`attname <> all(...)`), así que
    -- nombrar una columna inexistente no hace nada.
    'consentimiento_salud_registrado_por_uid', -- #1927
    'excluir_de_perfilado' -- #1922: oposición art. 21; una copia vieja la revertiría a false
  ];
  v_reemplazar text[];
  v_cambio boolean;
  v_tabla text;
  v_modo text;
  v_cols text;
  v_set text;
  v_pk text;
  v_modos jsonb := '{}'::jsonb;
  v_borradas_antes text[];
  v_socio text;
  v_reanonimizadas integer := 0;
  v_equipo_reanonimizado integer := 0;
  v_persona text;
  v_no_objeto integer;
  v_sin_estudio integer;
  v_ajenas integer;
begin
  if p_studio_id is null then
    raise exception 'restaurar_backup: falta el estudio' using errcode = '22023';
  end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
    raise exception 'restaurar_backup: la copia no es un objeto JSON' using errcode = '22023';
  end if;

  -- ── Defensa en profundidad (v4): nada se lee, se bloquea ni se escribe antes de esto ───────────
  if jsonb_typeof(p_snapshot -> '_meta') is distinct from 'object'
     or jsonb_typeof(p_snapshot -> '_meta' -> 'studio_id') is distinct from 'string'
     or btrim(p_snapshot -> '_meta' ->> 'studio_id') = '' then
    raise exception 'COPIA_SIN_METADATOS' using errcode = 'P0001',
      detail = 'La copia no trae _meta.studio_id; no se ha restaurado nada.';
  end if;
  if (p_snapshot -> '_meta' ->> 'studio_id') <> p_studio_id then
    raise exception 'COPIA_DE_OTRO_ESTUDIO' using errcode = 'P0001',
      detail = '_meta.studio_id no es el del estudio a restaurar; no se ha restaurado nada.';
  end if;
  foreach v_tabla in array c_tablas loop
    continue when not (p_snapshot ? v_tabla);
    if jsonb_typeof(p_snapshot -> v_tabla) is distinct from 'array' then
      raise exception 'COPIA_INCONSISTENTE' using errcode = 'P0001',
        detail = format('La tabla %s de la copia no es una lista; no se ha restaurado nada.', v_tabla);
    end if;
    select count(*) filter (where jsonb_typeof(e) is distinct from 'object'),
           count(*) filter (where jsonb_typeof(e) = 'object'
                              and jsonb_typeof(e -> 'studio_id') is distinct from 'string'),
           count(*) filter (where jsonb_typeof(e) = 'object'
                              and jsonb_typeof(e -> 'studio_id') = 'string'
                              and (e ->> 'studio_id') <> p_studio_id)
      into v_no_objeto, v_sin_estudio, v_ajenas
      from jsonb_array_elements(p_snapshot -> v_tabla) as t(e);
    if v_ajenas > 0 then
      raise exception 'COPIA_DE_OTRO_ESTUDIO' using errcode = 'P0001',
        detail = format('La tabla %s trae %s fila(s) de otro estudio; no se ha restaurado nada.', v_tabla, v_ajenas);
    end if;
    if v_no_objeto > 0 or v_sin_estudio > 0 then
      raise exception 'COPIA_INCONSISTENTE' using errcode = 'P0001',
        detail = format('La tabla %s trae %s fila(s) mal formadas; no se ha restaurado nada.', v_tabla, v_no_objeto + v_sin_estudio);
    end if;
  end loop;

  -- Dos restauraciones del mismo estudio a la vez se pisarían el plan.
  perform pg_advisory_xact_lock(hashtext('restaurar_backup:' || p_studio_id));

  select coalesce(array_agg(s.id), '{}') into v_borradas_antes
    from public.socios s
   where s.studio_id = p_studio_id and s.borrado_en is not null;

  -- ── Plan ───────────────────────────────────────────────────────────────────
  v_reemplazar := array(
    select u.t from unnest(c_tablas) as u(t)
     where u.t <> all(c_fiscales)
       and u.t <> all(c_actualizar)
       and p_snapshot ? u.t
  );
  loop
    v_cambio := false;
    foreach v_tabla in array v_reemplazar loop
      if exists (
        select 1
          from pg_constraint con
          join pg_class rc on rc.oid = con.conrelid
          join pg_namespace rn on rn.oid = rc.relnamespace
         where con.contype = 'f'
           and con.confrelid = format('public.%I', v_tabla)::regclass
           and con.conrelid <> con.confrelid
           and not (rn.nspname = 'public' and rc.relname = any(v_reemplazar))
      ) then
        v_reemplazar := array_remove(v_reemplazar, v_tabla);
        v_cambio := true;
      end if;
    end loop;
    exit when not v_cambio;
  end loop;

  foreach v_tabla in array c_tablas loop
    v_modo := case
      when not (p_snapshot ? v_tabla) then 'ausente'
      when v_tabla = any(c_actualizar) then 'actualizar'
      when v_tabla = any(v_reemplazar) then 'reemplazar'
      else 'insertar_faltantes'
    end;
    v_modos := v_modos || jsonb_build_object(v_tabla, v_modo);
  end loop;

  -- ── Borrado (orden inverso) ────────────────────────────────────────────────
  for i in reverse array_length(c_tablas, 1) .. 1 loop
    if v_modos ->> c_tablas[i] = 'reemplazar' then
      execute format('delete from public.%I where studio_id = $1', c_tablas[i]) using p_studio_id;
    end if;
  end loop;

  -- ── Inserción (orden directo) ──────────────────────────────────────────────
  foreach v_tabla in array c_tablas loop
    v_modo := v_modos ->> v_tabla;
    continue when v_modo = 'ausente';
    -- CASE y no OR: SQL no garantiza cortocircuito, y jsonb_array_length sobre
    -- algo que no es un array lanza error.
    continue when case when jsonb_typeof(p_snapshot -> v_tabla) = 'array'
                       then jsonb_array_length(p_snapshot -> v_tabla) else 0 end = 0;

    select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
      into v_cols
      from pg_attribute a
     where a.attrelid = format('public.%I', v_tabla)::regclass
       and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
       and (p_snapshot -> v_tabla -> 0) ? a.attname::text;
    continue when v_cols is null;

    if v_modo = 'actualizar' then
      select con.conname into v_pk
        from pg_constraint con
       where con.conrelid = format('public.%I', v_tabla)::regclass and con.contype = 'p';

      select string_agg(format('%I = excluded.%I', a.attname, a.attname), ', ' order by a.attnum)
        into v_set
        from pg_attribute a
       where a.attrelid = format('public.%I', v_tabla)::regclass
         and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
         and (p_snapshot -> v_tabla -> 0) ? a.attname::text
         and a.attname::text <> all(c_socios_no_vuelven_atras);

      execute format(
        'insert into public.%1$I as destino (%2$s) '
        || 'select %2$s from jsonb_populate_recordset(null::public.%1$I, $1) as r where r.studio_id = $2 '
        || case when v_set is null then 'on conflict do nothing'
                else 'on conflict on constraint %3$I do update set %4$s where destino.studio_id = $2' end,
        v_tabla, v_cols, v_pk, v_set)
      using p_snapshot -> v_tabla, p_studio_id;
    else
      execute format(
        'insert into public.%1$I (%2$s) '
        || 'select %2$s from jsonb_populate_recordset(null::public.%1$I, $1) as r where r.studio_id = $2 %3$s',
        v_tabla, v_cols, case when v_modo = 'insertar_faltantes' then 'on conflict do nothing' else '' end)
      using p_snapshot -> v_tabla, p_studio_id;
    end if;
  end loop;

  -- ── Supresiones: una copia vieja no resucita a nadie ───────────────────────
  for v_socio in
    select s.id
      from public.socios s
     where s.studio_id = p_studio_id
       and (s.borrado_en is not null
            or s.id = any(v_borradas_antes)
            or exists (select 1 from public.supresiones sp
                        where sp.studio_id = p_studio_id and sp.socio_id = s.id))
  loop
    perform public.anonimizar_socio(p_studio_id, v_socio, null, 'restauracion');
    v_reanonimizadas := v_reanonimizadas + 1;
  end loop;

  -- Persona del EQUIPO eliminada después de la copia (punto 9 de lib/backups/restauracion.ts):
  -- `anonimizar_instructor` es repetible a propósito. La ficha de una persona suprimida pasa a baja
  -- (si la copia la devolvió activa) y se vuelve a anonimizar, lo que además borra de nuevo lo que
  -- dependía de ella y la copia haya reinsertado. Si una guarda de la función se niega, la excepción
  -- aborta la restauración entera: mejor no restaurar que resucitar datos de una persona suprimida.
  for v_persona in
    select se.instructor_id
      from public.supresiones_equipo se
      join public.instructores i on i.id = se.instructor_id and i.studio_id = se.studio_id
     where se.studio_id = p_studio_id
  loop
    update public.instructores set activo = false
     where id = v_persona and studio_id = p_studio_id and activo is distinct from false;
    perform public.anonimizar_instructor(p_studio_id, v_persona, null);
    v_equipo_reanonimizado := v_equipo_reanonimizado + 1;
  end loop;

  return jsonb_build_object('modos', v_modos, 'reanonimizadas', v_reanonimizadas,
                            'equipo_reanonimizado', v_equipo_reanonimizado);
end;
$$;

comment on function public.restaurar_backup(text, jsonb) is
  'Restaura una copia sin tocar lo fiscal ni arrastrar cascadas, reaplica supresiones y rechaza antes de escribir toda copia ajena, sin _meta o inconsistente (v4). Solo service_role. Modos: lib/engines/backup-engine.ts.';

revoke all on function public.restaurar_backup(text, jsonb) from public;
revoke all on function public.restaurar_backup(text, jsonb) from anon;
revoke all on function public.restaurar_backup(text, jsonb) from authenticated;
grant execute on function public.restaurar_backup(text, jsonb) to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.restaurar_backup(text, jsonb)', 'EXECUTE') then
    raise exception 'anon puede ejecutar restaurar_backup';
  end if;
  if has_function_privilege('authenticated', 'public.restaurar_backup(text, jsonb)', 'EXECUTE') then
    raise exception 'authenticated puede ejecutar restaurar_backup: cualquier sesión reescribiría un estudio';
  end if;
  if not has_function_privilege('service_role', 'public.restaurar_backup(text, jsonb)', 'EXECUTE') then
    raise exception 'service_role no puede ejecutar restaurar_backup';
  end if;
end
$$;
