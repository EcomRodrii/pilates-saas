-- Devolver en la Caja una venta con un bono o una cuota ya entregados fallaba siempre.
--
-- 1. `devolver_venta_pos` leía la compra con LEFT JOIN a su tarifa y un FOR UPDATE sin decir de qué tabla. Postgres lo
--    rechaza («cannot be applied to the nullable side of an outer join»), así que la devolución no se apuntaba nunca. Desde
--    20260907150458, con cualquier tarifa. Solo hay que bloquear la compra: FOR UPDATE OF s.
-- 2. El cálculo previo (`p_simular`), que va ANTES de devolver el dinero, no miraba si la compra se podía quitar. Se sabía
--    después: con tarjeta, el dinero ya había vuelto y la devolución se rechazaba al apuntarla. Ahora lo dice antes, con el
--    importe en DETAIL (la ruta lo usa si ese dinero ya estaba devuelto fuera y solo hay que apuntarlo).
-- 3. Una compra renovada se paga con otro recibo: devolver la venta original anulaba también lo pagado después.
-- 4. Al funcionar la devolución, una cuota devuelta queda cancelada con su fecha de fin por delante. `reactivar_suscripcion` y
--    `periodo_cuota_anterior` daban su venta por cobrada: se reactivaba gratis. Una venta devuelta ya no es un pago.
--
-- Mismos permisos y mismas firmas. No toca ninguna fila.
do $cambio$
declare
  v record;
  v_def text;
begin
  for v in
    select * from (values
      ('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'variable',
       E'  v_sesiones_plan integer;\nBEGIN',
       E'  v_sesiones_plan integer;\n  v_bloqueo      text;\nBEGIN'),

      ('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'cálculo previo',
       E'      END IF;\n    END LOOP;\n    v_importe := ROUND(v_importe, 2);',
       E'      END IF;\n'
       || E'      -- Lo que no se puede quitar se dice aquí, antes de que salga el dinero.\n'
       || E'      IF v_rec.tipo = ''PLAN'' AND v_rec.suscripcion_id IS NOT NULL AND v_bloqueo IS NULL THEN\n'
       || E'        SELECT s.sesiones_restantes, COALESCE(public.bolsas_total(s.bolsas), pt.sesiones)\n'
       || E'          INTO v_sesiones, v_sesiones_plan\n'
       || E'          FROM public.suscripciones s\n'
       || E'          LEFT JOIN public.planes_tarifa pt ON pt.id = s.plan_id\n'
       || E'         WHERE s.id = v_rec.suscripcion_id AND s.studio_id = p_studio_id;\n'
       || E'        IF FOUND AND v_sesiones < v_sesiones_plan THEN\n'
       || E'          v_bloqueo := format(''BONO_YA_EMPEZADO:%s:%s'', v_rec.nombre, v_sesiones_plan - v_sesiones);\n'
       || E'        ELSIF EXISTS (SELECT 1 FROM public.recibos rc\n'
       || E'                       WHERE rc.studio_id = p_studio_id AND rc.suscripcion_id = v_rec.suscripcion_id\n'
       || E'                         AND rc.estado IN (''COBRADO'', ''EN_CURSO'', ''PENDIENTE'', ''FALLIDO'')) THEN\n'
       || E'          v_bloqueo := ''COMPRA_RENOVADA:'' || v_rec.nombre;\n'
       || E'        END IF;\n'
       || E'      END IF;\n'
       || E'    END LOOP;\n'
       || E'    v_importe := ROUND(v_importe, 2);\n'
       || E'    IF v_bloqueo IS NOT NULL THEN\n'
       || E'      RAISE EXCEPTION ''%'', v_bloqueo USING DETAIL = v_importe::text;\n'
       || E'    END IF;'),

      ('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'bloqueo',
       E'       WHERE s.id = v_rec.suscripcion_id AND s.studio_id = p_studio_id\n       FOR UPDATE;',
       E'       WHERE s.id = v_rec.suscripcion_id AND s.studio_id = p_studio_id\n       FOR UPDATE OF s;'),

      ('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'renovada',
       E'          RAISE EXCEPTION ''BONO_YA_EMPEZADO:%:%'', v_rec.nombre, v_sesiones_plan - v_sesiones;\n        END IF;\n        UPDATE public.suscripciones s',
       E'          RAISE EXCEPTION ''BONO_YA_EMPEZADO:%:%'', v_rec.nombre, v_sesiones_plan - v_sesiones;\n        END IF;\n'
       || E'        -- Su propio recibo es de una renovación: el de la venta cuelga de la venta.\n'
       || E'        IF EXISTS (SELECT 1 FROM public.recibos rc\n'
       || E'                    WHERE rc.studio_id = p_studio_id AND rc.suscripcion_id = v_rec.suscripcion_id\n'
       || E'                      AND rc.estado IN (''COBRADO'', ''EN_CURSO'', ''PENDIENTE'', ''FALLIDO'')) THEN\n'
       || E'          RAISE EXCEPTION ''COMPRA_RENOVADA:%'', v_rec.nombre;\n'
       || E'        END IF;\n'
       || E'        UPDATE public.suscripciones s'),

      ('public.reactivar_suscripcion(text,text,date,jsonb,text,boolean,boolean,numeric,jsonb)', 'variable',
       E'  v_venta text;\n',
       E'  v_venta text;\n  v_devuelta boolean;\n'),

      ('public.reactivar_suscripcion(text,text,date,jsonb,text,boolean,boolean,numeric,jsonb)', 'venta devuelta',
       E'    select v.estado into v_venta\n      from public.ventas_pos_lineas l join public.ventas_pos v on v.id = l.venta_id\n     where v.studio_id = p_studio_id and l.suscripcion_id = v_sus.id\n     order by v.id desc\n     limit 1\n     for share of v;\n',
       E'    select v.estado, v.devuelta_en is not null or l.devuelta_cantidad >= l.cantidad into v_venta, v_devuelta\n      from public.ventas_pos_lineas l join public.ventas_pos v on v.id = l.venta_id\n     where v.studio_id = p_studio_id and l.suscripcion_id = v_sus.id\n     order by v.id desc\n     limit 1\n     for share of v;\n'
       || E'    -- Con el dinero devuelto no le queda periodo pagado: reactivarla es empezar (y cobrar) otro.\n'
       || E'    if v_devuelta then\n      v_vigente := false;\n    end if;\n'),

      ('public.periodo_cuota_anterior(text,text,text,date)', 'venta devuelta',
       E'       where v.studio_id = p_studio_id and l.suscripcion_id = r.id\n',
       E'       where v.studio_id = p_studio_id and l.suscripcion_id = r.id\n         and v.devuelta_en is null and l.devuelta_cantidad < l.cantidad\n')
    ) as t(firma, que, antes, despues)
  loop
    v_def := pg_get_functiondef(v.firma::regprocedure);
    if array_length(string_to_array(v_def, v.antes), 1) is distinct from 2 then
      raise exception '%: el ancla «%» no aparece una sola vez', v.firma, v.que;
    end if;
    execute replace(v_def, v.antes, v.despues);
  end loop;
end;
$cambio$;
