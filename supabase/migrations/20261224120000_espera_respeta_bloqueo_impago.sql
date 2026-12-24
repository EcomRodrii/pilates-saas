-- La lista de espera aplica el mismo bloqueo por impago que `evaluar_reserva`: con `bloquear_reserva_impago`, quien tiene un
-- recibo fallido o devuelto no entra (directa ni con oferta) ni puede aceptar una oferta. Un recibo pendiente no bloquea.
-- La promoción automática lo aplica siempre; al aceptar, como en la reserva, el personal del estudio sí puede.

set lock_timeout = '5s';

do $mig$
declare
  c record;
  v_def text;
  v_veces int;
begin
  for c in
    select * from (values
      (1, 'public.promocionar_siguiente_espera(text,text,integer)',
          $a$v_conflicto := public.socio_tiene_conflicto_horario($a$,
          $n$if (select coalesce(st.bloquear_reserva_impago, false) from public.studios as st where st.id = p_studio_id)
       and public.socio_tiene_impago(p_studio_id, v_cand.socio_id) then
      continue;
    end if;

    v_conflicto := public.socio_tiene_conflicto_horario($n$),
      (2, 'public.aceptar_oferta_lista_espera(text,text,text)',
          $a$if now() > v_expira then raise exception 'OFERTA_CADUCADA'; end if;$a$,
          $n$if now() > v_expira then raise exception 'OFERTA_CADUCADA'; end if;
  if public.current_rol() is null
     and (select coalesce(st.bloquear_reserva_impago, false) from public.studios as st where st.id = p_studio_id)
     and public.socio_tiene_impago(p_studio_id, p_socio_id) then
    raise exception 'RESERVA_BLOQUEADA_IMPAGO';
  end if;$n$)
    ) as t(n, firma, antes, ahora)
    order by n
  loop
    v_def := pg_get_functiondef(c.firma::regprocedure);
    if position(c.ahora in v_def) > 0 then
      continue;
    end if;
    v_veces := (length(v_def) - length(replace(v_def, c.antes, ''))) / length(c.antes);
    if v_veces <> 1 then
      raise exception 'parche % sobre %: esperaba 1 aparición y hay %', c.n, c.firma, v_veces;
    end if;
    execute replace(v_def, c.antes, c.ahora);
  end loop;
end
$mig$;
