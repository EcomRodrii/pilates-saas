-- Solo lectura, antes de aplicar 20261224130000. Esperado: veces = 1, ya_aplicada = false, filtra_da_clases = true.
-- Apunta la huella para comprobar después una marcha atrás.
with f as (select pg_get_functiondef('public.rankear_candidatas(text, text)'::regprocedure) as def)
select (select count(*) from regexp_matches(f.def, $p$CASE WHEN o\.ult_sust IS NULL OR o\.ult_sust < now\(\) - interval '21 days'\s+THEN ARRAY\['hace semanas que no sustituye'\] ELSE ARRAY\[\]::text\[\] END$p$, 'g')) as veces,
       position('todavía no ha hecho ninguna sustitución' in f.def) > 0 as ya_aplicada,
       position('i.da_clases' in f.def) > 0 as filtra_da_clases,
       md5(f.def) as huella
  from f;
