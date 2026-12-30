-- SOLO LECTURA. Por cuál de las cuatro migraciones de «Aprobar cada reserva a mano» va la base: 1 = 20261230093000, 2 = …093100,
-- 3 = …093200, 4 = …093300. Mira el texto exacto de las ocho funciones que cambian y de la nueva, y quién puede llamarlas.
--
-- ORDEN PARA APLICAR: 1) esto dice NINGUNA APLICADA; 2) las cuatro, en orden y de una en una, y esto después de cada una: tiene que
-- subir de uno en uno; 3) con LAS CUATRO APLICADAS, fusionar el código seguido. El de antes funciona con ellas puestas, pero sin el
-- aviso de plazas por dar: donde se aprueba a mano, una plaza libre se queda vacía sin que el panel lo diga. Ninguna escribe filas.
-- Si dice PARAR, no seguir: alguna función ha cambiado y las huellas ya no valen.
-- PARA DESHACER: `revertir.sql`, y esto otra vez: NINGUNA APLICADA.
with h(firma, desde, huella) as (values
  ('public.cancelar_reserva_plaza(text,text,text,boolean)', 0, 'c4a4979c35579c230df5611e323973c1'),
  ('public.cancelar_reserva_plaza(text,text,text,boolean)', 1, 'd5d16f48b8e49c61a7349e088ec2a78c'),
  ('public.expirar_oferta_lista_espera(text,text)', 0, '04a708ab4a1534f98250217ac409a07e'),
  ('public.expirar_oferta_lista_espera(text,text)', 1, 'c3d48074547f8a329064aaea88ba5b4b'),
  ('public.promocionar_espera_de_sesion(text,text)', 0, 'f5706a3e9777b6734e55c44e2d249083'),
  ('public.promocionar_espera_de_sesion(text,text)', 1, '03986b95f047952068c29e92e88c01de'),
  ('public.revertir_compra_de_clase(text,text)', 0, '68f55c27de3323118c7d1934ce548294'),
  ('public.revertir_compra_de_clase(text,text)', 1, 'c0c6c8b310030862988dbad0023f4227'),
  ('public.estado_estudio_conteos(text,uuid,timestamptz,text[],text[],text[],integer)', 0, '2395be34c1cfbb8581b9abc252e8dae2'),
  ('public.estado_estudio_conteos(text,uuid,timestamptz,text[],text[],text[],integer)', 2, 'd6132f166087b449309d6e6da856c5f1'),
  ('public.promocionar_siguiente_espera(text,text,integer)', 0, 'cfc5a7bdfca536de6d3be6d37a28741f'),
  ('public.promocionar_siguiente_espera(text,text,integer)', 3, '4faf6d87244bf33b3556e9c5f99ae9c5'),
  ('public.promocionar_siguiente_espera(text,text,integer)', 4, '6352ba42812e15337dfac4c48592d5bc'),
  ('public.resolver_reserva_pendiente(text,text,boolean)', 0, 'd299ce9f5a0308760692deb96adfb082'),
  ('public.resolver_reserva_pendiente(text,text,boolean)', 3, 'd2bdf1be0a067248bd376054f0908ed7'),
  ('public.resolver_reserva_pendiente(text,text,boolean)', 4, 'fb58d0c08a205f2eba57360e254bd01a'),
  ('public.renumerar_lista_espera(text)', 0, 'f261328a0d666adb80ba1ffa28e0331d'),
  ('public.renumerar_lista_espera(text)', 4, '221656d384e7df0832300884fa4460bd'),
  ('public.promocionar_espera_automatica(text,text,integer)', 1, 'da89e232f19ce872b3447c618c7ebc6f')),
viva as (
  select f.firma, p.oid,
         md5(case when f.firma like '%espera_automatica(%' then p.prosrc else pg_get_functiondef(p.oid) end) as huella,
         p.oid is null or (has_function_privilege('service_role', p.oid, 'EXECUTE')
           and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('authenticated', p.oid, 'EXECUTE')) as permisos
    from (select distinct firma from h) f left join pg_proc p on p.oid = to_regprocedure(f.firma)::oid),
paso as (
  select g.n from generate_series(0, 4) as g(n) cross join viva v group by g.n
  having bool_and(v.permisos and v.huella is not distinct from (select h.huella from h where h.firma = v.firma and h.desde <= g.n order by h.desde desc limit 1))),
espera as (
  select count(*) as clases from public.sesiones s join public.studios st on st.id = s.studio_id
    left join public.tipos_clase tc on tc.id = s.tipo_clase_id and tc.studio_id = s.studio_id
   where s.inicio > now() and not coalesce(s.cancelada, false) and coalesce(tc.requiere_aprobacion, st.requiere_aprobacion, false)
     and exists (select 1 from public.reservas r where r.sesion_id = s.id and r.estado = 'LISTA_ESPERA'))
select 1 as orden, v.firma as que,
       coalesce((select case when max(h.desde) = 0 then 'como antes de las cuatro' else 'como la deja la ' || max(h.desde) end from h where h.firma = v.firma and h.huella = v.huella having count(*) > 0),
                case when v.oid is null then 'no existe' else 'DESCONOCIDA' end) || case when v.permisos then '' else ' · PERMISOS MAL' end as hay
  from viva v
union all select 2, 'Clases futuras donde se aprueba a mano y hay gente en espera (solo informa)', clases::text from espera
union all select 3, 'ESTADO', coalesce((select case n when 0 then 'NINGUNA APLICADA' when 4 then 'LAS CUATRO APLICADAS' else 'APLICADAS ' || n || ' DE 4' end from paso), 'PARAR: NO ES NINGÚN PUNTO CONOCIDO')
 order by 1, 2;
