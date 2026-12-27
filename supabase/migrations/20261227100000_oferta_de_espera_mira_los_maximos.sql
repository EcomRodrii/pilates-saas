-- I-047. Con plazo para aceptar, la plaza se ofrecía sin mirar los máximos: a quien ya tenía el mes o la semana llenos le
-- llegaba la oferta, se le rechazaba al aceptar y perdía el sitio. Ahora se le salta y SIGUE en la lista.
-- Se parchea la definición viva (no se copia la función); si el texto esperado no está exactamente una vez, falla.
do $mig$
declare
  v_def text := pg_get_functiondef('public.promocionar_siguiente_espera(text,text,integer)'::regprocedure);
  v_ancla text := 'and not public.socio_tiene_entitlement_activo(p_studio_id, v_cand.socio_id, v_tipo, public.hoy_estudio()) then
      continue;
    end if;';
begin
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) <> length(v_ancla) then
    raise exception 'promocionar_siguiente_espera no es la esperada';
  end if;
  execute replace(v_def, v_ancla, v_ancla || '

    -- Antes de OFRECER (la subida directa ya los mira abajo). Sin gastar nada: la recuperación se consume al aceptar.
    -- Un bono de respaldo paga lo que la cuota no puede, así que con él sí se ofrece (como al aceptar).
    if coalesce(p_plazo_minutos, 0) > 0
       and public.bono_de_respaldo(p_studio_id, v_cand.socio_id, v_tipo) is null then
      if v_exige_plan and public.cuota_de_baja_ese_dia(p_studio_id, v_cand.socio_id, v_tipo, v_inicio) then
        continue;
      end if;
      if public.calcular_excede_limite_mensual(p_studio_id, v_cand.socio_id, v_tipo, v_inicio) then
        continue;
      end if;
      if exists (select 1 from public.calcular_excede_limite_semanal(p_studio_id, v_cand.socio_id, v_tipo, v_inicio) ce
                  where ce.excede_total or ce.excede_tipo)
         and not exists (select 1 from public.recuperaciones rc
                          where rc.socio_id = v_cand.socio_id and rc.studio_id = p_studio_id
                            and rc.estado = ''DISPONIBLE'' and rc.caduca_el >= public.hoy_estudio()) then
        continue;
      end if;
    end if;');
end
$mig$;
