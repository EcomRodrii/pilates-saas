-- Va DESPUÉS de 20261229113000, que arregló la devolución en la Caja. Al funcionar, quedaban abiertos cinco casos:
--
-- 1. Una cuota devuelta queda cancelada con su fecha de fin por delante. `reactivar_suscripcion` y `periodo_cuota_anterior`
--    daban su venta por cobrada: se reactivaba gratis y no se podía volver a vender. Una venta devuelta ya no es un pago.
-- 2. Una compra renovada se paga con otro recibo: devolver la venta original anulaba también lo pagado después. Se rechaza,
--    en el cálculo previo (antes de devolver el dinero) y al apuntarla.
-- 3. Una cuota cambiada por otra (`sus-camb-<id>`, `sus-renov-<id>`) hereda el periodo de la que se vendió: devolver esa venta
--    dejaba la nueva activa sin pagar. Se rechaza igual, en los dos momentos.
-- 4. La cuota devuelta conservaba su fecha de fin, y renovarla sumaba el periodo nuevo detrás del que se devolvió. Se queda
--    sin fecha, como al deshacer la entrega de un recibo: si vuelve, su periodo cuenta desde el día en que lo paga.
-- 5. El rechazo del cálculo previo lleva el importe en DETAIL: la ruta lo usa si ese dinero ya se había devuelto fuera
--    (desde la app del datáfono) y solo hay que apuntarlo.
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

      ('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'cálculo previo: qué lo impide',
       E'      -- Un bono empezado no se devuelve: se dice aquí, antes de que salga el dinero.\n'
       || E'      IF v_rec.tipo = ''PLAN'' AND v_rec.suscripcion_id IS NOT NULL THEN\n',
       E'      -- Lo que no se puede quitar se dice aquí, antes de que salga el dinero.\n'
       || E'      IF v_rec.tipo = ''PLAN'' AND v_rec.suscripcion_id IS NOT NULL AND v_bloqueo IS NULL THEN\n'),

      ('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'cálculo previo: con su importe',
       E'          RAISE EXCEPTION ''BONO_YA_EMPEZADO:%:%'', v_rec.nombre, v_sesiones_plan - v_sesiones;\n        END IF;\n      END IF;\n    END LOOP;\n    v_importe := ROUND(v_importe, 2);',
       E'          v_bloqueo := format(''BONO_YA_EMPEZADO:%s:%s'', v_rec.nombre, v_sesiones_plan - v_sesiones);\n'
       || E'        ELSIF EXISTS (SELECT 1 FROM public.recibos rc\n'
       || E'                       WHERE rc.studio_id = p_studio_id AND rc.suscripcion_id = v_rec.suscripcion_id\n'
       || E'                         AND rc.estado IN (''COBRADO'', ''EN_CURSO'', ''PENDIENTE'', ''FALLIDO'')) THEN\n'
       || E'          v_bloqueo := ''COMPRA_RENOVADA:'' || v_rec.nombre;\n'
       || E'        ELSIF EXISTS (SELECT 1 FROM public.suscripciones n\n'
       || E'                       WHERE n.studio_id = p_studio_id\n'
       || E'                         AND n.id IN (''sus-camb-'' || v_rec.suscripcion_id, ''sus-renov-'' || v_rec.suscripcion_id)) THEN\n'
       || E'          v_bloqueo := ''COMPRA_CAMBIADA:'' || v_rec.nombre;\n'
       || E'        END IF;\n'
       || E'      END IF;\n'
       || E'    END LOOP;\n'
       || E'    v_importe := ROUND(v_importe, 2);\n'
       || E'    IF v_bloqueo IS NOT NULL THEN\n'
       || E'      RAISE EXCEPTION ''%'', v_bloqueo USING DETAIL = v_importe::text;\n'
       || E'    END IF;'),

      ('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'renovada',
       E'          RAISE EXCEPTION ''BONO_YA_EMPEZADO:%:%'', v_rec.nombre, v_sesiones_plan - v_sesiones;\n        END IF;\n        UPDATE public.suscripciones s',
       E'          RAISE EXCEPTION ''BONO_YA_EMPEZADO:%:%'', v_rec.nombre, v_sesiones_plan - v_sesiones;\n        END IF;\n'
       || E'        -- Su propio recibo es de una renovación: el de la venta cuelga de la venta.\n'
       || E'        IF EXISTS (SELECT 1 FROM public.recibos rc\n'
       || E'                    WHERE rc.studio_id = p_studio_id AND rc.suscripcion_id = v_rec.suscripcion_id\n'
       || E'                      AND rc.estado IN (''COBRADO'', ''EN_CURSO'', ''PENDIENTE'', ''FALLIDO'')) THEN\n'
       || E'          RAISE EXCEPTION ''COMPRA_RENOVADA:%'', v_rec.nombre;\n'
       || E'        ELSIF EXISTS (SELECT 1 FROM public.suscripciones n\n'
       || E'                       WHERE n.studio_id = p_studio_id\n'
       || E'                         AND n.id IN (''sus-camb-'' || v_rec.suscripcion_id, ''sus-renov-'' || v_rec.suscripcion_id)) THEN\n'
       || E'          RAISE EXCEPTION ''COMPRA_CAMBIADA:%'', v_rec.nombre;\n'
       || E'        END IF;\n'
       || E'        UPDATE public.suscripciones s'),

      ('public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'cuota sin fecha',
       E'           SET estado = ''CANCELADA'', sesiones_restantes = 0\n         WHERE s.id = v_rec.suscripcion_id',
       E'           SET estado = ''CANCELADA'', sesiones_restantes = 0,\n'
       || E'               fecha_fin = CASE WHEN EXISTS (SELECT 1 FROM public.planes_tarifa pt\n'
       || E'                                              WHERE pt.id = s.plan_id AND pt.studio_id = s.studio_id AND pt.tipo = ''MENSUAL'')\n'
       || E'                                THEN NULL ELSE s.fecha_fin END\n'
       || E'         WHERE s.id = v_rec.suscripcion_id'),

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
