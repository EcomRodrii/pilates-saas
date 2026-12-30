-- Deshace, juntas, las cuatro migraciones de «Aprobar cada reserva a mano»: 20261230093000, …093100, …093200 y …093300. Las ocho funciones
-- vuelven a su texto de antes, con los comentarios que tuvieran, y la nueva desaparece. O todo o nada: es una sola orden, y si alguna no
-- queda como estaba (porque otra migración posterior la haya cambiado) u otra función usa la nueva, se para y no deshace nada. También
-- vale si solo se llegó a aplicar alguna, o si se guardaron sin sus comentarios. NO es una migración del repo.
--
-- No toca ninguna fila: reservas, puestos en la cola, ofertas y pagos se quedan como estén. Lo que vuelve es el comportamiento:
--   · Donde se aprueba a mano, al liberarse una plaza la primera de la espera sube otra vez SOLA, también sin haber pagado si no hay nada
--     a la venta. Quien ya esté esperando con sitio libre no sube en el momento, sino en el siguiente movimiento de esa clase.
--   · Aprobar una pendiente puede confirmar encima de una plaza ofrecida, y «Ofrecer plaza» puede ofrecerla dos veces.
--   · Una reserva pagada que se aprueba sin plaza vuelve a esperar por orden de llegada. Su pago no cambia.
--
-- ORDEN: 1) `estado.sql`, para saber por dónde va y cuántas clases tienen gente esperando; 2) esto; 3) `estado.sql`: NINGUNA APLICADA, y
-- los mismos md5 que antes de aplicarlas; 4) revertir el código, cuyos textos prometen lo que hacían las migraciones (funciona sin ellas:
-- el aviso de plazas por dar no sale). El registro de migraciones las seguirá dando por aplicadas: para ponerlas otra vez, a mano.
set lock_timeout = '5s';

do $rev$
declare
  c record;
  v_def text;
  v_ahora text;
  v_desde int;
  v_mal text;
begin
  -- Del último cambio al primero. El que no esté, no estaba aplicado. Se busca con sus comentarios y, si no, sin ellos.
  for c in
    select * from (values
      (1, 'public.resolver_reserva_pendiente(text,text,boolean)',
$x$  update reservas set estado = v_estado, posicion_espera = v_pos where id = p_reserva_id;
  -- Su puesto de verdad: si la pagó, delante de quien no ha pagado (20261230093300).
  if v_estado = 'LISTA_ESPERA' then
    perform public.renumerar_lista_espera(v_sesion_id);
    select r.posicion_espera into v_pos from reservas as r where r.id = p_reserva_id;
  end if;
$x$,
$x$  update reservas set estado = v_estado, posicion_espera = v_pos where id = p_reserva_id;
$x$),
      (2, 'public.promocionar_siguiente_espera(text,text,integer)',
$x$and (pc.prioridad_espera_desde is not null or pc.motivo = 'PENDIENTE_APROBACION')) asc nulls last$x$,
$x$and pc.prioridad_espera_desde is not null) asc nulls last$x$),
      (3, 'public.promocionar_siguiente_espera(text,text,integer)',
$x$select min(coalesce(pc.prioridad_espera_desde, pc.pagado_en)) from public.pagos_clase as pc
$x$,
$x$select min(pc.prioridad_espera_desde) from public.pagos_clase as pc
$x$),
      (4, 'public.renumerar_lista_espera(text)',
$x$and (pc.prioridad_espera_desde is not null or pc.motivo = 'PENDIENTE_APROBACION')) asc nulls last$x$,
$x$and pc.prioridad_espera_desde is not null) asc nulls last$x$),
      (5, 'public.renumerar_lista_espera(text)',
$x$select min(coalesce(pc.prioridad_espera_desde, pc.pagado_en)) from public.pagos_clase as pc
$x$,
$x$select min(pc.prioridad_espera_desde) from public.pagos_clase as pc
$x$),
      (6, 'public.resolver_reserva_pendiente(text,text,boolean)',
$x$  -- Queda sitio, pero está ofrecido a alguien de la espera (20261230093200): ni se le quita ni se mueve esta reserva.
  if v_aforo is not null and v_ocupadas < v_aforo
     and v_ocupadas + (select count(*) from reservas as r
                        where r.sesion_id = v_sesion_id and r.estado = 'LISTA_ESPERA' and r.oferta_expira_en > now()) >= v_aforo then
    raise exception 'PLAZA_OFRECIDA';
  end if;

  if v_aforo is null or v_ocupadas < v_aforo then
    v_estado := 'CONFIRMADA';
$x$,
$x$  if v_aforo is null or v_ocupadas < v_aforo then
    v_estado := 'CONFIRMADA';
$x$),
      (7, 'public.promocionar_siguiente_espera(text,text,integer)',
$x$  -- La ofrecida cuenta como ocupada mientras la oferta siga viva (20261230093200). Se cuenta con la clase ya bloqueada.
  select count(*) into v_ocupadas from reservas as r
   where r.sesion_id = p_sesion_id
     and (r.estado in ('CONFIRMADA', 'ASISTIDA') or (r.estado = 'LISTA_ESPERA' and r.oferta_expira_en > now()));
$x$,
$x$  select count(*) into v_ocupadas from reservas as r
   where r.sesion_id = p_sesion_id and r.estado in ('CONFIRMADA', 'ASISTIDA');
$x$),
      (8, 'public.revertir_compra_de_clase(text,text)',
$x$from public.promocionar_espera_automatica($x$,
$x$from public.promocionar_siguiente_espera($x$),
      (9, 'public.promocionar_espera_de_sesion(text,text)',
$x$from public.promocionar_espera_automatica($x$,
$x$from public.promocionar_siguiente_espera($x$),
      (10, 'public.expirar_oferta_lista_espera(text,text)',
$x$from public.promocionar_espera_automatica($x$,
$x$from public.promocionar_siguiente_espera($x$),
      (11, 'public.cancelar_reserva_plaza(text,text,text,boolean)',
$x$from public.promocionar_espera_automatica($x$,
$x$from public.promocionar_siguiente_espera($x$)
    ) as t(n, firma, ahora, antes) order by t.n
  loop
    v_def := pg_get_functiondef(c.firma::regprocedure);
    foreach v_ahora in array array[c.ahora, regexp_replace(c.ahora, '^[ \t]*--[^\n]*\n', '', 'gn')] loop
      if strpos(v_def, v_ahora) > 0 then
        execute replace(v_def, v_ahora, c.antes);
        exit;
      end if;
    end loop;
  end loop;

  -- El recuento de plazas por dar es un bloque entero: desde su primera línea hasta el final de la función.
  v_def := pg_get_functiondef('public.estado_estudio_conteos(text,uuid,timestamptz,text[],text[],text[],integer)'::regprocedure);
  v_desde := coalesce(
    nullif(strpos(v_def, E'\n  -- Clases con plaza libre y gente en espera donde se aprueba a mano: la plaza la da el estudio (20261230093100).\n'), 0),
    strpos(v_def, E'\n  if ''plazasPorDar'' = any(p_fuentes) then\n'));
  if v_desde > 0 then
    execute left(v_def, v_desde - 1) || substr(v_def, strpos(v_def, E'\n  return v_res;\n'));
  end if;

  -- La base no sabe qué funciones llaman a otra: si queda alguna que use la nueva, borrarla la rompería al ejecutarse.
  select string_agg(p.oid::regprocedure::text, ', ') into v_mal
    from pg_proc p
   where p.prosrc ~ 'promocionar_espera_automatica\s*\(' and p.pronamespace <> pg_my_temp_schema()
     and p.oid is distinct from to_regprocedure('public.promocionar_espera_automatica(text,text,integer)')::oid;
  if v_mal is not null then
    raise exception 'LA_USA_OTRA_FUNCION: %', v_mal;
  end if;
  drop function if exists public.promocionar_espera_automatica(text,text,integer);

  -- Como estaban (las huellas de `estado.sql`), o no se deshace nada.
  select string_agg(t.firma, ', ') into v_mal
    from (values
      ('public.cancelar_reserva_plaza(text,text,text,boolean)', 'e9e9522496abbb472bb2ef9d992c08ec'),
      ('public.expirar_oferta_lista_espera(text,text)', '939e6a82ab45cbc503ed74058a3bb432'),
      ('public.promocionar_espera_de_sesion(text,text)', '9f35ee45d5528bc0756e5eea499197a1'),
      ('public.revertir_compra_de_clase(text,text)', '3d71080f76e8f748555fa048edbe0019'),
      ('public.estado_estudio_conteos(text,uuid,timestamptz,text[],text[],text[],integer)', 'df978375109412d39d2e0df7d797e098'),
      ('public.promocionar_siguiente_espera(text,text,integer)', 'ba415b0b6553b24fc396c0c24ea1b931'),
      ('public.resolver_reserva_pendiente(text,text,boolean)', '6e8a101ea286ffeecefd0531afb345de'),
      ('public.renumerar_lista_espera(text)', '4a951781b0b9fc503bf137a8ae9a2fac')
    ) as t(firma, huella)
   where md5(btrim(regexp_replace(regexp_replace(pg_get_functiondef(t.firma::regprocedure), '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))) <> t.huella;
  if v_mal is not null then
    raise exception 'REVERSION_NO_EXACTA: %', v_mal;
  end if;
end
$rev$;
