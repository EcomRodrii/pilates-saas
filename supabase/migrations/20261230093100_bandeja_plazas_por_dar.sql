-- «Lo que espera tu visto bueno» cuenta las clases con una plaza libre y gente en lista de espera donde el estudio aprueba a
-- mano. Con la migración anterior (20261230093000) ahí nadie sube solo, así que el estudio tiene que enterarse de que le toca.
--
-- Solo es un recuento para el panel: no escribe nada ni envía nada. Con el ajuste apagado cuenta 0. Devuelve cuántas clases y
-- cuál es la primera, para que la línea la abra. Una plaza está libre con la misma cuenta que «Ofrecer plaza»: averías, ofertas
-- vivas y apartadas aparte. Y solo si queda alguien sin oferta y el centro no cierra ese día, que es cuando se puede dar.
--
-- Se añade a la definición viva de `estado_estudio_conteos` (no se copia la función); si el final no está exactamente una vez,
-- falla y no se aplica nada. La firma y los permisos no cambian.
do $mig$
declare
  c_firma constant regprocedure := 'public.estado_estudio_conteos(text,uuid,timestamptz,text[],text[],text[],integer)'::regprocedure;
  c_fin constant text := E'\n  return v_res;\n';
  c_bloque constant text := $bloque$
  -- Clases con plaza libre y gente en espera donde se aprueba a mano: la plaza la da el estudio (20261230093100).
  if 'plazasPorDar' = any(p_fuentes) then
    v_res := v_res || jsonb_build_object('plazasPorDar', jsonb_build_object('clases', 0, 'sesionId', null));
    -- Quien no aprueba a mano en ningún sitio no paga la cuenta: esto corre cada vez que se abre el panel.
    if exists (select 1 from public.studios st where st.id = p_studio_id and st.requiere_aprobacion)
       or exists (select 1 from public.tipos_clase tc where tc.studio_id = p_studio_id and tc.requiere_aprobacion) then
      -- Primero las clases con alguien a quien dar la plaza (las menos) y solo en esas se cuenta el sitio.
      with con_espera as materialized (
        select s.id, s.inicio
          from public.sesiones s
          join public.studios st on st.id = s.studio_id
          left join public.tipos_clase tc on tc.id = s.tipo_clase_id and tc.studio_id = s.studio_id
         where s.studio_id = p_studio_id and s.inicio > p_ahora and not coalesce(s.cancelada, false)
           and coalesce(tc.requiere_aprobacion, st.requiere_aprobacion, false)
           and exists (
             select 1 from public.reservas r
              where r.sesion_id = s.id and r.studio_id = p_studio_id
                and r.estado = 'LISTA_ESPERA' and r.oferta_expira_en is null)
      ), libres as (
        select c.id, c.inicio
          from con_espera c
         where not public.fecha_en_cierre(p_studio_id, (c.inicio at time zone 'Europe/Madrid')::date)
           and public.aforo_efectivo(c.id) > public.plazas_apartadas(c.id) + (
             select count(*) from public.reservas r
              where r.sesion_id = c.id and r.studio_id = p_studio_id
                and (r.estado in ('CONFIRMADA', 'ASISTIDA') or (r.estado = 'LISTA_ESPERA' and r.oferta_expira_en > p_ahora)))
      )
      select v_res || jsonb_build_object('plazasPorDar', jsonb_build_object(
               'clases', count(*), 'sesionId', (array_agg(l.id order by l.inicio, l.id))[1]))
        into v_res from libres l;
    end if;
  end if;
$bloque$;
  v_def text := pg_get_functiondef(c_firma);
begin
  if length(v_def) - length(replace(v_def, c_fin, '')) <> length(c_fin) then
    raise exception '% no es la esperada', c_firma;
  end if;
  execute replace(v_def, c_fin, c_bloque || c_fin);

  if has_function_privilege('anon', c_firma, 'EXECUTE') or has_function_privilege('authenticated', c_firma, 'EXECUTE') then
    raise exception '%: permisos incorrectos', c_firma;
  end if;
end
$mig$;
