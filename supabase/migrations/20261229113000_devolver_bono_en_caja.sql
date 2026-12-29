-- Devolver en la Caja una venta con un bono o una cuota ya entregados fallaba siempre.
--
-- 1. `devolver_venta_pos` leía la compra con LEFT JOIN a su tarifa y un FOR UPDATE sin decir de qué tabla. Postgres lo
--    rechaza («cannot be applied to the nullable side of an outer join»), así que la devolución no se apuntaba nunca. Desde
--    20260907150458, con cualquier tarifa. Solo hay que bloquear la compra: FOR UPDATE OF s.
-- 2. El cálculo previo (`p_simular`), que va ANTES de devolver el dinero, no miraba si el bono estaba empezado. Se sabía
--    después: con tarjeta, el dinero ya había vuelto y la devolución se rechazaba al apuntarla. Ahora lo dice antes.
--
-- Mismos permisos y misma firma. No toca ninguna fila.
do $cambio$
declare
  v_def text := pg_get_functiondef('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)'::regprocedure);
  v record;
begin
  for v in
    select * from (values
      ('bloqueo',
       E'       WHERE s.id = v_rec.suscripcion_id AND s.studio_id = p_studio_id\n       FOR UPDATE;',
       E'       WHERE s.id = v_rec.suscripcion_id AND s.studio_id = p_studio_id\n       FOR UPDATE OF s;'),
      ('cálculo previo',
       E'      END IF;\n    END LOOP;\n    v_importe := ROUND(v_importe, 2);',
       E'      END IF;\n'
       || E'      -- Un bono empezado no se devuelve: se dice aquí, antes de que salga el dinero.\n'
       || E'      IF v_rec.tipo = ''PLAN'' AND v_rec.suscripcion_id IS NOT NULL THEN\n'
       || E'        SELECT s.sesiones_restantes, COALESCE(public.bolsas_total(s.bolsas), pt.sesiones)\n'
       || E'          INTO v_sesiones, v_sesiones_plan\n'
       || E'          FROM public.suscripciones s\n'
       || E'          LEFT JOIN public.planes_tarifa pt ON pt.id = s.plan_id\n'
       || E'         WHERE s.id = v_rec.suscripcion_id AND s.studio_id = p_studio_id;\n'
       || E'        IF FOUND AND v_sesiones < v_sesiones_plan THEN\n'
       || E'          RAISE EXCEPTION ''BONO_YA_EMPEZADO:%:%'', v_rec.nombre, v_sesiones_plan - v_sesiones;\n'
       || E'        END IF;\n'
       || E'      END IF;\n'
       || E'    END LOOP;\n    v_importe := ROUND(v_importe, 2);')
    ) as t(que, antes, despues)
  loop
    if array_length(string_to_array(v_def, v.antes), 1) is distinct from 2 then
      raise exception 'devolver_venta_pos: el ancla «%» no aparece una sola vez', v.que;
    end if;
    v_def := replace(v_def, v.antes, v.despues);
  end loop;
  execute v_def;
end;
$cambio$;
