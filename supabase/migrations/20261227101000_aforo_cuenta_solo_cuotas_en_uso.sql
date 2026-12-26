-- I-116. El límite de 12 actividades contaba también las de cuotas archivadas o sin vender y sin nadie dentro: al pasarse,
-- se paraba la venta de todas las que controlan aforo. Cuentan las que están a la venta (o en venta interna), las que
-- tienen a alguien (cuota viva, plaza en camino o cambio de cuota sin cobrar) y la que se está comprobando.
-- Se parchea la definición viva para no deshacer cambios anteriores de la función.
-- ⚠️ ORDEN: después de 20261226200000, que redefine `capacidad_ventana` entera. Aplicada al revés, borraría este filtro.
do $mig$
declare
  v_def text := pg_get_functiondef('public.capacidad_ventana(text,date,date,text,uuid)'::regprocedure);
  v_patron text := '(where p\.studio_id = p_studio_id and p\.tipo = ''MENSUAL'')(;\s+v_k := )';
  v_filtro text := '\1
     and ((p.archivado_en is null and (p.activo or p.venta_interna))
       or p.id = p_plan_extra
       or exists (select 1 from public.suscripciones s
                   where s.studio_id = p.studio_id and s.plan_id = p.id and s.estado in (''ACTIVA'', ''PAUSADA''))
       or exists (select 1 from public.tarifa_altas_plazas z
                   where z.studio_id = p.studio_id and z.plan_id = p.id and z.estado = ''RESERVADA'')
       or exists (select 1 from public.suscripciones a
                    join public.recibos r on r.id = ''rec-camb-'' || a.id and r.studio_id = a.studio_id
                   where a.studio_id = p.studio_id and a.plan_id = p.id
                     and r.estado in (''PENDIENTE'', ''EN_CURSO'', ''FALLIDO'')))\2';
begin
  if (select count(*) from regexp_matches(v_def, v_patron, 'g')) <> 1 then
    raise exception 'capacidad_ventana no es la esperada';
  end if;
  execute regexp_replace(v_def, v_patron, v_filtro);
end
$mig$;
