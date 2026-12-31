-- En la migración 20261231120000 van la tabla y sus funciones (sin caducidad).
-- PROPUESTA SIN APLICAR NI EJECUTADA CONTRA NINGÚN POSTGRES. No es una migración.
-- Cola interna de tareas (lib/cola). Solo service_role.
create table public.cola_tareas (
  id             uuid primary key default gen_random_uuid(),
  tipo           text not null,
  clave          text not null,
  carga          jsonb not null,
  pasos          jsonb not null default '{}'::jsonb,
  estado         text not null default 'pendiente' check (estado in ('pendiente','en_curso','hecha','muerta')),
  intentos       int  not null default 0,
  disponible_en  timestamptz not null default now(),
  reclamada_hasta timestamptz,
  ficha          uuid,
  codigo_error   text check (codigo_error in ('paso_fallido','sin_intentos','por_conciliar')),
  creada_en      timestamptz not null default now(),
  -- Rastro sin datos personales: cuándo se le quitó una clienta suprimida o caducó.
  minimizada_en  timestamptz,
  caducada_en    timestamptz,
  -- Lo único que sobrevive a la caducidad: números para conciliar.
  recuento       jsonb,
  -- Excepción a la caducidad (nunca a la supresión): con motivo y fecha de fin.
  retener_hasta  timestamptz,
  retener_motivo text check (retener_motivo in ('incidencia','reclamacion')),
  check ((retener_hasta is null) = (retener_motivo is null)),
  -- Caducada no vuelve a la vida, tampoco a mano.
  constraint cola_caducada_no_vive check (caducada_en is null or estado in ('hecha','muerta'))
);
-- Idempotencia del encolado: una sola viva por clave.
create unique index cola_tareas_viva on public.cola_tareas (tipo, clave) where estado in ('pendiente','en_curso');
-- Las de clave `estudio@día` son únicas para siempre, también hechas: es el registro de que ese día ya
-- está encolado.
create unique index cola_tareas_dia on public.cola_tareas (tipo, clave) where position('@' in clave) > 0;
create index cola_tareas_listas on public.cola_tareas (tipo, disponible_en) where estado in ('pendiente','en_curso');
alter table public.cola_tareas enable row level security;
revoke all on public.cola_tareas from public, anon, authenticated;

create function public.cola_encolar(p_tipo text, p_clave text, p_carga jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cola_tareas (tipo, clave, carga) values (p_tipo, p_clave, p_carga)
  on conflict (tipo, clave) where estado in ('pendiente','en_curso') do nothing;
  return found;
end $$;

-- Crea la de ese día si no existe en ningún estado. Si murió, la reabre con sus pasos (lo hecho no se
-- repite), como mucho una vez por hora.
create function public.cola_encolar_dia(p_tipo text, p_clave text, p_carga jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cola_tareas (tipo, clave, carga) values (p_tipo, p_clave, p_carga) on conflict do nothing;
  if found then return true; end if;
  update public.cola_tareas set estado = 'pendiente', intentos = 0, codigo_error = null, disponible_en = now()
   where tipo = p_tipo and clave = p_clave and estado = 'muerta' and caducada_en is null
     and codigo_error in ('paso_fallido', 'sin_intentos') and disponible_en <= now() - interval '1 hour';
  return found;
end $$;

create function public.cola_reclamar(p_tipo text, p_concurrencia int, p_plazo_s int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.cola_tareas;
begin
  -- Contar las que están en curso y reclamar otra tiene que ser atómico.
  perform pg_advisory_xact_lock(hashtext('cola_tareas:' || p_tipo));
  if (select count(*) from public.cola_tareas
       where tipo = p_tipo and estado = 'en_curso' and reclamada_hasta > now()) >= p_concurrencia then
    return null;
  end if;
  update public.cola_tareas set estado = 'en_curso', ficha = gen_random_uuid(), intentos = intentos + 1,
         reclamada_hasta = now() + make_interval(secs => p_plazo_s)
   where id = (select id from public.cola_tareas
                where tipo = p_tipo
                  and ((estado = 'pendiente' and disponible_en <= now())
                    or (estado = 'en_curso' and reclamada_hasta <= now()))
                order by disponible_en, creada_en limit 1 for update skip locked)
   returning * into t;
  if t.id is null then return null; end if;
  return jsonb_build_object('id', t.id, 'tipo', t.tipo, 'carga', t.carga, 'pasos', t.pasos, 'intentos', t.intentos, 'ficha', t.ficha);
end $$;

create function public.cola_guardar_paso(p_id uuid, p_ficha uuid, p_paso text, p_valor jsonb, p_plazo_s int) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  -- Avanzar reinicia los intentos: Inngest los cuenta por paso.
  update public.cola_tareas set pasos = pasos || jsonb_build_object(p_paso, p_valor), intentos = 1,
         reclamada_hasta = now() + make_interval(secs => p_plazo_s)
   where id = p_id and ficha = p_ficha and estado = 'en_curso';
  return found;
end $$;

create function public.cola_completar(p_id uuid, p_ficha uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  -- Minimización: hecha la tarea, no queda ni carga ni resultados.
  update public.cola_tareas set estado = 'hecha', carga = '{}', pasos = '{}', clave = case when position('@' in clave) > 0 then clave else id::text end, ficha = null, reclamada_hasta = null
   where id = p_id and ficha = p_ficha and estado = 'en_curso';
  return found;
end $$;

create function public.cola_soltar(p_id uuid, p_ficha uuid, p_espera_s int, p_gasta boolean, p_muerto boolean, p_codigo text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.cola_tareas set
         estado = case when p_muerto then 'muerta' else 'pendiente' end,
         intentos = case when p_gasta then intentos else intentos - 1 end,
         disponible_en = now() + make_interval(secs => p_espera_s),
         codigo_error = p_codigo, ficha = null, reclamada_hasta = null
   where id = p_id and ficha = p_ficha and estado = 'en_curso';
  return found;
end $$;

create function public.cola_proximo_en_s() returns int
language sql security definer set search_path = '' as $$
  -- Sin tareas vivas, NULL: GREATEST ignora los NULL y daría 0.
  select case when min(cuando) is null then null else greatest(0, ceil(extract(epoch from min(cuando) - now())))::int end
    from (select case when estado = 'en_curso' then reclamada_hasta else disponible_en end as cuando
            from public.cola_tareas where estado in ('pendiente','en_curso')) v;
$$;

-- ¿Hay algo que se pueda reclamar YA? Lo usa el cron de 10 min (cola-tareas-cron.sql).
create function public.cola_hay_lista(p_tipo text) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from public.cola_tareas where tipo = p_tipo
    and ((estado = 'pendiente' and disponible_en <= now()) or (estado = 'en_curso' and reclamada_hasta <= now())));
$$;

-- Quita de un resultado guardado todo lo de esas clientas: elementos de lista y
-- pasos cuyo nombre acaba en su id (`valorar-<clase>-<clienta>`).
create function public.cola_sin(p_v jsonb, p_ids text[]) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_v) = 'object' then
    return (select coalesce(jsonb_object_agg(e.key, public.cola_sin(e.value, p_ids)), '{}'::jsonb) from jsonb_each(p_v) e
             where not exists (select 1 from unnest(p_ids) i where right(e.key, length(i) + 1) = '-' || i));
  elsif jsonb_typeof(p_v) = 'array' then
    return (select coalesce(jsonb_agg(public.cola_sin(a.value, p_ids) order by a.ordinality), '[]'::jsonb)
              from jsonb_array_elements(p_v) with ordinality a
             where coalesce(a.value ->> 'socio_id', a.value ->> 'socioId', a.value #>> '{}') is null
                or not (coalesce(a.value ->> 'socio_id', a.value ->> 'socioId', a.value #>> '{}') = any (p_ids)
                  -- claves compuestas de automatizaciones: `c:regla:socia:recibo:acción`
                  or exists (select 1 from unnest(p_ids) i
                              where jsonb_typeof(a.value) = 'string'
                                and position(':' || i || ':' in ':' || (a.value #>> '{}') || ':') > 0)));
  end if;
  return p_v;
end $$;

-- Supresión. A quien esté ejecutando una tarea del estudio se le retira la ficha,
-- aunque aún no conste la clienta: podría estar a punto de guardarla. Se retoma al
-- vencer su plazo, cuando aquel proceso ya no existe.
create function public.cola_olvidar_socias(p_studio text, p_socios text[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.cola_tareas set
         pasos = public.cola_sin(pasos, p_socios),
         minimizada_en = case when public.cola_sin(pasos, p_socios) <> pasos then now() else minimizada_en end,
         estado = case when estado = 'en_curso' then 'pendiente' else estado end,
         intentos = case when estado = 'en_curso' then greatest(intentos - 1, 0) else intentos end,
         disponible_en = case when estado = 'en_curso' then greatest(reclamada_hasta, now()) else disponible_en end,
         ficha = null, reclamada_hasta = null
   where carga ->> 'studioId' = p_studio and estado in ('pendiente','en_curso','muerta')
     -- Sustituciones no lleva datos de clientas, y retirarle la ficha a mitad dejaría a la candidata sin seguimiento.
     and tipo <> 'sustitucion-escalar';
  get diagnostics n = row_count;
  return n;
end $$;

-- Qué quedaba por hacer, en números, antes de vaciar una tarea. `sin_resultado`: con
-- correo, sin envío anotado ni aviso en la app.
create function public.cola_recuento(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  with paso as (select key, value -> 'v' as v from jsonb_each(p)),
  n as (
    select
      (select coalesce(jsonb_array_length(v), 0) from paso where key = 'clases-terminadas') as clases,
      (select count(*) from paso where key like 'pedir-%') as preparadas,
      (select count(*) from paso, jsonb_array_elements(coalesce(v -> 'lista', '[]')) e
        where key like 'pedir-%' and e ->> 'tieneEmail' = 'true') as con_correo,
      (select count(*) from paso, jsonb_array_elements(coalesce(v -> 'conAviso', '[]')) e
        where key like 'valorar-inapp-%') as avisadas,
      count(*) filter (where v in ('1', 'true')) as enviados,
      count(*) filter (where v = '2') as por_conciliar,
      count(*) filter (where v in ('0', 'false')) as no_enviados
    from (select v from paso where key like 'valorar-%' and key not like 'valorar-inapp-%') envio
  ),
  r as (
    select greatest(coalesce(clases, 0) - preparadas, 0) as clases_sin_preparar, enviados, por_conciliar, no_enviados,
           greatest(con_correo - avisadas - enviados - por_conciliar - no_enviados, 0) as sin_resultado,
           (p = '{}'::jsonb)::int as sin_empezar
      from n
  )
  select to_jsonb(r) || jsonb_build_object('pendientes', clases_sin_preparar + por_conciliar + sin_resultado + sin_empezar) from r;
$$;

-- Caducidad por finalidad: pasados p_dias ya no tiene sentido pedir la valoración ni
-- conservar datos para diagnosticar. Queda la fila (tipo, estado, código, fechas y recuento).
create function public.cola_caducar(p_tipo text, p_dias int) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  -- La petición se hace sobre clases de las últimas 48 h: menos cortaría trabajo vigente.
  if p_dias is null or p_dias < 2 then raise exception 'cola_caducar: mínimo 2 días'; end if;
  update public.cola_tareas set estado = 'muerta', recuento = public.cola_recuento(pasos), carga = '{}', pasos = '{}', clave = case when position('@' in clave) > 0 then clave else id::text end,
         ficha = null, reclamada_hasta = null, caducada_en = now()
   where tipo = p_tipo and caducada_en is null and estado <> 'hecha'
     and (estado <> 'en_curso' or reclamada_hasta <= now())
     and creada_en < now() - make_interval(days => p_dias)
     and (retener_hasta is null or retener_hasta <= now());
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.cola_recuento(jsonb), public.cola_sin(jsonb,text[]), public.cola_olvidar_socias(text,text[]), public.cola_caducar(text,int)
  from public, anon, authenticated;
grant execute on function public.cola_olvidar_socias(text,text[]), public.cola_caducar(text,int) to service_role;

revoke all on function public.cola_encolar(text,text,jsonb), public.cola_encolar_dia(text,text,jsonb), public.cola_reclamar(text,int,int),
  public.cola_guardar_paso(uuid,uuid,text,jsonb,int), public.cola_completar(uuid,uuid),
  public.cola_soltar(uuid,uuid,int,boolean,boolean,text), public.cola_proximo_en_s(), public.cola_hay_lista(text) from public, anon, authenticated;
grant execute on function public.cola_encolar(text,text,jsonb), public.cola_encolar_dia(text,text,jsonb), public.cola_reclamar(text,int,int),
  public.cola_guardar_paso(uuid,uuid,text,jsonb,int), public.cola_completar(uuid,uuid),
  public.cola_soltar(uuid,uuid,int,boolean,boolean,text), public.cola_proximo_en_s(), public.cola_hay_lista(text) to service_role;
-- Antes de aplicar: decidir plazos (7 días propuestos) y prueba en supabase/tests.
