-- Una reserva ya pagada que se aprueba cuando la clase se ha llenado pasa a la lista de espera, y ahora va delante de quien no ha
-- pagado (decisión del fundador, 30-dic-2026). Entre pagadas, por orden de pago.
--
-- Quien paga y entra en la espera directamente ya tenía esa prioridad (20261006102145): se la da `prioridad_espera_desde`. La que
-- quedó pendiente de aprobar nace sin esa marca, porque al pagar todavía no estaba en ninguna cola. Aquí no se escribe nada en
-- su pago: las dos funciones que ordenan la cola leen también cuándo se pagó. Así vale igual para las que ya están esperando,
-- y si el pago se devuelve deja de contar solo.
--
--   · `renumerar_lista_espera` (qué puesto se enseña) y `promocionar_siguiente_espera` (a quién le toca) llevan EL MISMO orden.
--   · `resolver_reserva_pendiente` renumera al dejarla en la espera: antes le ponía el último puesto aunque no fuera el suyo.
--
-- El orden solo elige entre quienes esperan: no da plazas, no toca ofertas hechas y no cobra. Se parchea la definición viva; si
-- el texto esperado no está exactamente una vez, falla y no se aplica nada.
set lock_timeout = '5s';

do $mig$
declare
  c record;
  v_def text;
begin
  for c in
    select f.firma, t.antes, t.ahora
      from (values
        (1, $a$select min(pc.prioridad_espera_desde) from public.pagos_clase as pc
$a$, $n$select min(coalesce(pc.prioridad_espera_desde, pc.pagado_en)) from public.pagos_clase as pc
$n$),
        (2, $a$and pc.prioridad_espera_desde is not null) asc nulls last$a$,
            $n$and (pc.prioridad_espera_desde is not null or pc.motivo = 'PENDIENTE_APROBACION')) asc nulls last$n$)
      ) as t(n, antes, ahora)
      cross join (values ('public.renumerar_lista_espera(text)'), ('public.promocionar_siguiente_espera(text,text,integer)')) as f(firma)
    union all
    select 'public.resolver_reserva_pendiente(text,text,boolean)',
$a$  update reservas set estado = v_estado, posicion_espera = v_pos where id = p_reserva_id;
$a$,
$n$  update reservas set estado = v_estado, posicion_espera = v_pos where id = p_reserva_id;
  -- Su puesto de verdad: si la pagó, delante de quien no ha pagado (20261230093300).
  if v_estado = 'LISTA_ESPERA' then
    perform public.renumerar_lista_espera(v_sesion_id);
    select r.posicion_espera into v_pos from reservas as r where r.id = p_reserva_id;
  end if;
$n$
  loop
    v_def := pg_get_functiondef(c.firma::regprocedure);
    if length(v_def) - length(replace(v_def, c.antes, '')) <> length(c.antes) then
      raise exception '% no es la esperada', c.firma;
    end if;
    execute replace(v_def, c.antes, c.ahora);
  end loop;

  -- `create or replace` conserva los permisos: que sigan siendo solo del servidor.
  if exists (
    select 1
      from unnest(array['public.renumerar_lista_espera(text)', 'public.promocionar_siguiente_espera(text,text,integer)',
                        'public.resolver_reserva_pendiente(text,text,boolean)']) as f(firma)
      cross join unnest(array['anon', 'authenticated']) as rol(nombre)
     where has_function_privilege(rol.nombre, f.firma, 'EXECUTE')
  ) then
    raise exception 'permisos inesperados';
  end if;
end
$mig$;
