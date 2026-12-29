-- Solo lee. Foto comparable del esquema: funciones (huella, dueño, permisos), columnas, restricciones, triggers, políticas, índices y permisos.
-- Se guarda antes de aplicar 20261228120000_bonos_combinados y se compara después de `revertir.sql`: tienen que ser idénticas.
--   psql -f foto-esquema.sql > antes.txt   ·   … > despues.txt   ·   diff antes.txt despues.txt
\pset format unaligned
\pset tuples_only on
\pset pager off
select 'F|'||p.oid::regprocedure||'|'||md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a),'-')||'|'||coalesce(obj_description(p.oid,'pg_proc'),'')
  from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind in ('f','p') order by 1;
select 'C|'||c.relname||'|'||a.attname||'|'||format_type(a.atttypid,a.atttypmod)||'|'||a.attnotnull||'|'||coalesce(pg_get_expr(d.adbin,d.adrelid),'')||'|'||coalesce((select string_agg(x::text, ',' order by x::text) from unnest(a.attacl) x),'-')||'|'||coalesce(col_description(c.oid,a.attnum),'')
  from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
 where c.relnamespace='public'::regnamespace and c.relkind in ('r','v','m','p') order by 1;
select 'K|'||conrelid::regclass||'|'||conname||'|'||pg_get_constraintdef(oid)||'|'||convalidated from pg_constraint where connamespace='public'::regnamespace order by 1;
select 'T|'||tgrelid::regclass||'|'||pg_get_triggerdef(oid)||'|'||tgenabled::text from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace) order by 1;
select 'P|'||schemaname||'.'||tablename||'|'||policyname||'|'||cmd||'|'||coalesce(qual,'')||'|'||coalesce(with_check,'') from pg_policies where schemaname='public' order by 1;
select 'I|'||indexdef from pg_indexes where schemaname='public' order by 1;
select 'R|'||c.relname||'|'||coalesce((select string_agg(x::text, ',' order by x::text) from unnest(c.relacl) x),'-')||'|'||c.relrowsecurity from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','v','m','p','S') order by 1;
