-- «Si cancela fuera de plazo, pierde la clase», en las cuotas mensuales con tope.
--
-- Con un bono, cancelar tarde ya gastaba la sesión. Con una cuota no: el tope semanal y el mensual cuentan reservas
-- CONFIRMADA/ASISTIDA/NO_ASISTIO, así que cancelar (a la hora que fuera) devolvía la clase.
--
-- Diseño:
--   · El ajuste es de la TARIFA y nace apagado: ningún estudio cambia de política al aplicar esto.
--   · Se decide AL CANCELAR y se guarda en la reserva (`gasta_clase_cuota`). Encender o apagar el ajuste después no
--     reescribe lo ya cancelado.
--   · Solo lo marca `cancelar_reserva_plaza` sin `p_omitir_penalizacion`: baja, pausa, plaza fija retirada, plataformas y
--     demás cortes del sistema pasan `true`, y la cancelación de una clase o un cierre hacen UPDATE directo.
--   · No marca si no tenía plaza (lista de espera, pendiente), si la clase ya empezó, ni si la reserva la pagó un bono
--     o una recuperación (cada uno tiene ya su propia regla de devolución).
--   · Una clase se gasta UNA vez: si vuelve a apuntarse a esa misma sesión cuenta la reserva nueva, y dos cancelaciones
--     tardías de la misma sesión cuentan como una. Con el tope lleno no puede volver a la clase que soltó tarde.
--   · Si después el estudio cancela la clase, deja de contar sola: las tres cuentas ya excluyen `sesiones.cancelada`.

-- Si hay una transacción larga sobre `reservas`, mejor fallar y reintentar que dejar encoladas las reservas de todos.
set lock_timeout = '5s';

alter table public.planes_tarifa
  add column if not exists cancelacion_tardia_gasta_clase boolean not null default false;

comment on column public.planes_tarifa.cancelacion_tardia_gasta_clase is
  'Cuotas MENSUAL con tope semanal o mensual: si la alumna cancela fuera de plazo, esa clase sigue contando para el tope. De serie, no.';

alter table public.reservas
  add column if not exists gasta_clase_cuota boolean not null default false;

comment on column public.reservas.gasta_clase_cuota is
  'Cancelada fuera de plazo por una cuota con cancelacion_tardia_gasta_clase: cuenta para los topes de la cuota. Lo decide cancelar_reserva_plaza.';

create or replace function public.cancelacion_gasta_clase_de_cuota(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_reserva_id text)
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1
      from public.suscripciones as s
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
     where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
       and p.tipo = 'MENSUAL'
       and p.cancelacion_tardia_gasta_clase
       and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
       and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
  )
  and not exists (
    select 1 from public.recuperaciones as rc
     where rc.studio_id = p_studio_id and rc.usada_en_reserva_id = p_reserva_id and rc.estado = 'USADA'
  );
$function$;

revoke all on function public.cancelacion_gasta_clase_de_cuota(text, text, text, text) from public;
revoke all on function public.cancelacion_gasta_clase_de_cuota(text, text, text, text) from anon;
revoke all on function public.cancelacion_gasta_clase_de_cuota(text, text, text, text) from authenticated;
grant execute on function public.cancelacion_gasta_clase_de_cuota(text, text, text, text) to service_role;

-- Se parchean las funciones VIVAS en vez de copiarlas enteras: `calcular_excede_limite_semanal` ya no es la del último
-- fichero que la define (20261008165935 le cambió el «hoy»), y una copia desharía eso en silencio. Cada sustitución
-- comprueba cuántas veces encaja; si no es la esperada, la migración falla entera.
do $$
declare
  v_def text;
  v_nueva text;
  v_cuenta_antes constant text := $s$r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')$s$;
  v_cuenta_ahora constant text := $s$(r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or (r.estado = 'CANCELADA' and r.gasta_clase_cuota and not exists (
              select 1 from public.reservas as otra
               where otra.studio_id = r.studio_id and otra.socio_id = r.socio_id and otra.sesion_id = r.sesion_id
                 and (otra.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')
                      or (otra.estado = 'CANCELADA' and otra.gasta_clase_cuota and otra.id < r.id)))))$s$;
  v_cancela_antes constant text := $s$update reservas set estado = 'CANCELADA', posicion_espera = null, oferta_expira_en = null,$s$;
  v_cancela_ahora constant text := $s$update reservas set estado = 'CANCELADA', posicion_espera = null, oferta_expira_en = null,
         gasta_clase_cuota = case
           when v_estado = 'CONFIRMADA' and v_tardia and v_inicio > now() and not p_omitir_penalizacion
                and v_res_socio is not null and bono_suscripcion_id is null
           then public.cancelacion_gasta_clase_de_cuota(p_studio_id, v_res_socio, v_tipo_clase_id, p_reserva_id)
           else false end,$s$;
  v_objetivo record;
  v_veces int;
begin
  for v_objetivo in
    select * from (values
      ('public.calcular_excede_limite_mensual(text,text,text,timestamp with time zone)', v_cuenta_antes, v_cuenta_ahora, 1),
      ('public.calcular_excede_limite_semanal(text,text,text,timestamp with time zone)', v_cuenta_antes, v_cuenta_ahora, 2),
      ('public.cancelar_reserva_plaza(text,text,text,boolean)', v_cancela_antes, v_cancela_ahora, 1)
    ) as t(firma, antes, ahora, veces)
  loop
    v_def := pg_get_functiondef(v_objetivo.firma::regprocedure);
    if position('gasta_clase_cuota' in v_def) > 0 then
      continue; -- ya aplicada
    end if;
    v_veces := (length(v_def) - length(replace(v_def, v_objetivo.antes, ''))) / length(v_objetivo.antes);
    if v_veces <> v_objetivo.veces then
      raise exception '%: se esperaban % coincidencias y hay %', v_objetivo.firma, v_objetivo.veces, v_veces;
    end if;
    v_nueva := replace(v_def, v_objetivo.antes, v_objetivo.ahora);
    execute v_nueva;
  end loop;

  if has_function_privilege('anon', 'public.cancelar_reserva_plaza(text,text,text,boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.cancelar_reserva_plaza(text,text,text,boolean)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.cancelar_reserva_plaza(text,text,text,boolean)', 'EXECUTE') then
    raise exception 'cancelar_reserva_plaza: permisos inesperados tras CREATE OR REPLACE';
  end if;
end $$;
