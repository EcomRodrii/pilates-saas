-- Una plaza ofrecida a alguien de la lista de espera no se da a otra persona mientras corre su plazo, en las dos funciones que
-- dan plaza porque el estudio lo pide:
--
--   · «Ofrecer plaza» (`promocionar_siguiente_espera`). Bloquea la clase antes de contar, pero bajo ese bloqueo solo contaba
--     las confirmadas: dos pulsaciones a la vez ofrecían la misma plaza a dos personas, y a la segunda en aceptar se le
--     cancelaba por clase llena. Ahora la que llega después espera a la primera, ve su oferta y no hace nada.
--   · Aprobar una reserva pendiente (`resolver_reserva_pendiente`). Confirmaba encima de la oferta. Ahora se rechaza con
--     PLAZA_OFRECIDA y la pendiente se queda como estaba, con su pago: se aprueba cuando conteste o caduque.
--
-- Lo que hace quien reserva DIRECTAMENTE no cambia: lo sigue decidiendo cada estudio con `lista_espera_reserva_plaza_ofrecida`
-- (de serie no: la toma la primera persona que reserve), en `evaluar_reserva`.
--
-- No toca ninguna fila: las ofertas ya hechas se aceptan igual que antes. Se parchea la definición viva (no se copia la
-- función); si el texto esperado no está exactamente una vez, falla y no se aplica nada.
set lock_timeout = '5s';

do $mig$
declare
  c record;
  v_def text;
begin
  for c in
    select * from (values
      ('public.promocionar_siguiente_espera(text,text,integer)',
$a$  select count(*) into v_ocupadas from reservas as r
   where r.sesion_id = p_sesion_id and r.estado in ('CONFIRMADA', 'ASISTIDA');
$a$,
$n$  -- La ofrecida cuenta como ocupada mientras la oferta siga viva (20261230093200). Se cuenta con la clase ya bloqueada.
  select count(*) into v_ocupadas from reservas as r
   where r.sesion_id = p_sesion_id
     and (r.estado in ('CONFIRMADA', 'ASISTIDA') or (r.estado = 'LISTA_ESPERA' and r.oferta_expira_en > now()));
$n$),
      ('public.resolver_reserva_pendiente(text,text,boolean)',
$a$  if v_aforo is null or v_ocupadas < v_aforo then
    v_estado := 'CONFIRMADA';
$a$,
$n$  -- Queda sitio, pero está ofrecido a alguien de la espera (20261230093200): ni se le quita ni se mueve esta reserva.
  if v_aforo is not null and v_ocupadas < v_aforo
     and v_ocupadas + (select count(*) from reservas as r
                        where r.sesion_id = v_sesion_id and r.estado = 'LISTA_ESPERA' and r.oferta_expira_en > now()) >= v_aforo then
    raise exception 'PLAZA_OFRECIDA';
  end if;

  if v_aforo is null or v_ocupadas < v_aforo then
    v_estado := 'CONFIRMADA';
$n$)
    ) as t(firma, antes, ahora)
  loop
    v_def := pg_get_functiondef(c.firma::regprocedure);
    if length(v_def) - length(replace(v_def, c.antes, '')) <> length(c.antes) then
      raise exception '% no es la esperada', c.firma;
    end if;
    execute replace(v_def, c.antes, c.ahora);
  end loop;

  -- `create or replace` conserva los permisos: que sigan siendo solo del servidor.
  if has_function_privilege('anon', 'public.promocionar_siguiente_espera(text,text,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.promocionar_siguiente_espera(text,text,integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.resolver_reserva_pendiente(text,text,boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.resolver_reserva_pendiente(text,text,boolean)', 'EXECUTE') then
    raise exception 'permisos inesperados';
  end if;
end
$mig$;
