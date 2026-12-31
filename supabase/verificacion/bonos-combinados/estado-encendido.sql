-- SOLO LECTURA Y SOLO NÚMEROS: ni nombres ni identificadores. Cómo están los bonos combinados en todos los estudios. Vale antes y después.
-- Las líneas 2 a 6 suman la 1: cada estudio está en una y solo una.
--   Paso 1 (20261231020000_bonos_combinados_editor_en_todos): la 4 pasa a 0 y se suma a la 3. Cambia la 9.
--   Paso 2 (abrir-venta-en-todos.sql): la 3 pasa a 0 y se suma a la 2; la 8 pasa a 0 y se suma a la 7. Cambia la 9.
--   Lo demás no se mueve en ninguno. La 5 y la 6 son los que ningún paso toca: si no son los que se esperan, parar y mirar.
-- Antes del paso 1, la 2, la 3 y la 8 son 0.
-- La 10 tiene que ser 0: son sedes a las que CUALQUIER cambio en su fila les pondría fecha de fin de contrato, con el borrado de datos detrás.
-- Si no lo es, el paso 1 se niega solo; los demás ficheros no lo miran, así que comprobarlo antes.
with e as (
  select s.bonos_combinados_activo as activo, s.bonos_combinados_venta_abierta as abierta,
         coalesce((to_jsonb(s) ->> 'bonos_combinados_en_todos')::boolean, false) as en_todos,  -- antes del paso 1, la columna no existe
         s.bonos_combinados_tarifa_cerrada is null and s.bonos_combinados_cobro_abierto is null as sin_decidir,
         (select count(*) from public.planes_tarifa as p where p.studio_id = s.id and p.tipo = 'BONO' and p.reparto_sesiones is not null) as combinadas,
         (select count(*) from public.planes_tarifa as p where p.studio_id = s.id and p.tipo = 'BONO' and p.reparto_sesiones is not null
             and p.archivado_en is null and (p.activo is true or p.venta_interna is true)) as publicadas
    from public.studios as s),
g as (
  select e.abierta, e.publicadas,
         case when e.en_todos and e.abierta then 2 when e.en_todos and e.activo then 3
              when e.en_todos or e.activo or not e.sin_decidir then 6 when e.combinadas > 0 then 5 else 4 end as linea
    from e),
serie as (
  select string_agg(coalesce(pg_get_expr(d.adbin, d.adrelid), 'sin valor'), ' · ' order by a.attname) as valores
    from pg_attribute as a left join pg_attrdef as d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attrelid = 'public.studios'::regclass
     and a.attname in ('bonos_combinados_activo', 'bonos_combinados_cobro_abierto', 'bonos_combinados_tarifa_cerrada', 'bonos_combinados_venta_abierta'))
select 1 as n, 'estudios' as que, count(*)::text as cuantos from g
union all select 2, 'los crean y los venden', count(*)::text from g where linea = 2
union all select 3, 'los crean, con la venta cerrada: los abre el paso 2', count(*)::text from g where linea = 3
union all select 4, 'apagados: los enciende el paso 1', count(*)::text from g where linea = 4
union all select 5, 'APARTE: apagados y con un bono combinado ya creado', count(*)::text from g where linea = 5
union all select 6, 'APARTE: tocados a mano, o apagados a mano después', count(*)::text from g where linea = 6
union all select 7, 'bonos combinados que hoy se pueden vender', coalesce(sum(publicadas), 0)::text from g where abierta
union all select 8, 'bonos combinados publicados que esperan al paso 2', coalesce(sum(publicadas), 0)::text from g where linea = 3
union all select 9, 'un estudio nuevo nace', case valores
              when 'true · ''RESPETAR''::text · ''OCULTAS''::text · true' then 'con el editor y la venta abierta'
              when 'true · ''RESPETAR''::text · ''OCULTAS''::text · false' then 'con el editor y la venta cerrada'
              when 'false · sin valor · sin valor · false' then 'apagado' else 'de otra forma: ' || valores end from serie
-- La misma regla que `fijar_contrato_terminado`.
union all select 10, 'sedes que recibirían fecha de fin de contrato con cualquier cambio', count(*)::text
            from public.studios as s join public.cadenas as c on c.id = s.cadena_id
            where s.contrato_terminado_en is null and coalesce(s.subscription_status, 'canceled') in ('canceled', 'incomplete_expired')
              and c.subscription_status in ('canceled', 'incomplete_expired')
              and (s.supresion_pedida_en is not null or not exists (select 1 from public.studios as h where h.cadena_id = s.cadena_id and h.id <> s.id
                and h.subscription_status is not null and h.subscription_status not in ('canceled', 'incomplete_expired')))
order by n;
