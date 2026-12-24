-- Antes de cobrar una clase se pregunta a `evaluar_reserva` si, pagándola, habrá plaza. Con la cuota de baja y sin bono
-- contestaba «sin plan» (lo que va a comprar todavía no existe) y no se podía pagar una clase posterior a la baja.
-- `con_compra` dice que lo que se va a comprar pagará esta clase. Solo cambia esa respuesta: la reserva no lo manda, así
-- que sin bono ni recuperación la plaza se sigue rechazando.

set lock_timeout = '5s';

do $mig$
declare
  v_def text;
  v_veces int;
  c_antes constant text := '(v_exigir_entitlement or (';
  c_ahora constant text := '(v_exigir_entitlement or (not coalesce((p_opciones ->> ''con_compra'')::boolean, false) and';
begin
  v_def := pg_get_functiondef('public.evaluar_reserva(text,text,text,jsonb)'::regprocedure);
  if position(c_ahora in v_def) > 0 then
    return;
  end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'evaluar_reserva: esperaba 1 aparición y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end
$mig$;
