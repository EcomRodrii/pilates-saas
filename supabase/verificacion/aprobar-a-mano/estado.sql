-- SOLO LECTURA. Por cuál de las cuatro migraciones de «Aprobar cada reserva a mano» va la base: 1 = 20261230093000, 2 = …093100,
-- 3 = …093200, 4 = …093300. Mira las ocho funciones que cambian y la nueva, y quién puede llamarlas.
--
-- Las huellas son de lo que HACE cada función, sin comentarios ni espacios: en producción hay cuerpos guardados sin sus comentarios.
-- Al lado sale el principio del md5 del texto entero, para comprobar que después de deshacer es el mismo de antes.
--
-- ORDEN PARA APLICAR: 1) esto dice NINGUNA APLICADA (apuntar los md5); 2) las cuatro, en orden y de una en una, y esto después de cada
-- una: tiene que subir de uno en uno; 3) con LAS CUATRO APLICADAS, fusionar el código seguido. Ninguna escribe filas. El código de antes
-- no se rompe con ellas puestas, pero no las cuenta: una plaza libre donde se aprueba a mano se queda vacía sin que el panel lo diga, y
-- al aprobar una pendiente cuya plaza está ofrecida sale «PLAZA_OFRECIDA» tal cual.
-- Si dice PARAR, no seguir: alguna función hace otra cosa que la esperada y las huellas ya no valen.
-- PARA DESHACER: `revertir.sql`, y esto otra vez: NINGUNA APLICADA, con los mismos md5.
with h(firma, desde, huella) as (values
  ('public.cancelar_reserva_plaza(text,text,text,boolean)', 0, 'e9e9522496abbb472bb2ef9d992c08ec'),
  ('public.cancelar_reserva_plaza(text,text,text,boolean)', 1, '0e39be7635992208259f9c99da542a5d'),
  ('public.expirar_oferta_lista_espera(text,text)', 0, '939e6a82ab45cbc503ed74058a3bb432'),
  ('public.expirar_oferta_lista_espera(text,text)', 1, '8d2704c0de2bf312cbfcf9cd37cd60ed'),
  ('public.promocionar_espera_de_sesion(text,text)', 0, '9f35ee45d5528bc0756e5eea499197a1'),
  ('public.promocionar_espera_de_sesion(text,text)', 1, '5007e3a8b0cd86551c8eb88756052328'),
  ('public.revertir_compra_de_clase(text,text)', 0, '3d71080f76e8f748555fa048edbe0019'),
  ('public.revertir_compra_de_clase(text,text)', 1, '65cb0d884c6deba40da88ceeb35a6607'),
  ('public.estado_estudio_conteos(text,uuid,timestamptz,text[],text[],text[],integer)', 0, 'df978375109412d39d2e0df7d797e098'),
  ('public.estado_estudio_conteos(text,uuid,timestamptz,text[],text[],text[],integer)', 2, '1503c3e03395289f7b39dd09fa51d733'),
  ('public.promocionar_siguiente_espera(text,text,integer)', 0, 'ba415b0b6553b24fc396c0c24ea1b931'),
  ('public.promocionar_siguiente_espera(text,text,integer)', 3, 'c1e0a69240cc783fd3376bc0cca2b160'),
  ('public.promocionar_siguiente_espera(text,text,integer)', 4, '4734de62fb7bab2ae63677bc7b96859d'),
  ('public.resolver_reserva_pendiente(text,text,boolean)', 0, '6e8a101ea286ffeecefd0531afb345de'),
  ('public.resolver_reserva_pendiente(text,text,boolean)', 3, '2e31c48e3be8819b955fbb9086b94ec7'),
  ('public.resolver_reserva_pendiente(text,text,boolean)', 4, '9c365f25de829c7f5795b1a3fd6b6f79'),
  ('public.renumerar_lista_espera(text)', 0, '4a951781b0b9fc503bf137a8ae9a2fac'),
  ('public.renumerar_lista_espera(text)', 4, '4fa269e44bd2bd31d2f4126528d74c79'),
  ('public.promocionar_espera_automatica(text,text,integer)', 1, 'e1ee64d71f23c5883bd8d6811d67c4b1')),
viva as (
  select f.firma, p.oid, left(md5(pg_get_functiondef(p.oid)), 10) as texto,
         md5(btrim(regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))) as huella,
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
       case when v.oid is null then 'no existe' else
         coalesce((select case when max(h.desde) = 0 then 'como antes de las cuatro' else 'como la deja la ' || max(h.desde) end
                     from h where h.firma = v.firma and h.huella = v.huella having count(*) > 0), 'DESCONOCIDA')
         || case when v.permisos then '' else ' · PERMISOS MAL' end || ' · ' || v.texto end as hay
  from viva v
union all select 2, 'Clases futuras donde se aprueba a mano y hay gente en espera (solo informa)', clases::text from espera
union all select 3, 'ESTADO', coalesce((select case n when 0 then 'NINGUNA APLICADA' when 4 then 'LAS CUATRO APLICADAS' else 'APLICADAS ' || n || ' DE 4' end from paso), 'PARAR: NO ES NINGÚN PUNTO CONOCIDO')
 order by 1, 2;
