-- Cuota comprada por adelantado: no da derechos antes de su inicio.
--
-- Columna nueva y vacía en todo lo ya vendido (NULL = como siempre). No se usa `fecha_inicio`: las cuotas
-- existentes e importadas la tienen con otros significados y cerrarlas por ella cambiaría contratos en vigor.
-- Todavía NADA la escribe: la venta con inicio futuro va aparte (falta decidir cuándo se cobra).
--
-- Antes de su inicio no paga reservas (tampoco de clases posteriores). En plazas fijas se mira el día de la
-- clase: mirar «hoy» haría que se soltara la plaza de quien aún no ha empezado.

alter table public.suscripciones add column if not exists derechos_desde date;

comment on column public.suscripciones.derechos_desde is
  'Primer día en que la cuota da derechos. NULL = desde el alta. Solo la escribe el servidor.';

do $patch$
declare
  v record;
  v_def text;
  v_n int;
begin
  for v in select * from (values
    ('socio_tiene_entitlement_activo', 's', 1, 'public.hoy_estudio()'),
    ('elegir_bono_consumible',         's', 2, 'public.hoy_estudio()'),
    ('evaluar_reserva',                's', 1, 'public.hoy_estudio()'),
    ('elegir_grupo_de_cuota',          's', 1, 'public.hoy_estudio()'),
    ('reservar_plaza_con_cobertura',   's', 1, 'public.hoy_estudio()'),
    ('cuota_cubre_plaza_fija',         'su', 1, 'p_fecha')
  ) as t(funcion, alias, veces, dia)
  loop
    select pg_get_functiondef(p.oid) into strict v_def
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v.funcion;
    if position('derechos_desde' in v_def) > 0 then continue; end if;
    v_n := (length(v_def) - length(replace(v_def, v.alias || '.estado = ''ACTIVA''', '')))
           / length(v.alias || '.estado = ''ACTIVA''');
    if v_n <> v.veces then
      raise exception 'derechos_desde: % tiene % anclas y se esperaban %', v.funcion, v_n, v.veces;
    end if;
    execute replace(v_def, v.alias || '.estado = ''ACTIVA''',
      format('%1$s.estado = ''ACTIVA'' and (%1$s.derechos_desde is null or %1$s.derechos_desde <= %2$s)', v.alias, v.dia));
  end loop;
end
$patch$;

-- La fecha la escribe solo el servidor: la política de UPDATE deja al personal tocar la fila, y adelantarla o
-- borrarla desde el navegador daría acceso antes de lo vendido.
create or replace function public.suscripciones_derechos_solo_servidor()
returns trigger language plpgsql set search_path = ''
as $function$
begin
  if current_user in ('authenticated', 'anon') and new.derechos_desde is distinct from old.derechos_desde then
    raise exception 'SUSCRIPCION_SOLO_SERVIDOR' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke all on function public.suscripciones_derechos_solo_servidor() from public, anon, authenticated;
drop trigger if exists trg_suscripciones_derechos_solo_servidor on public.suscripciones;
create trigger trg_suscripciones_derechos_solo_servidor before update of derechos_desde on public.suscripciones
  for each row execute function public.suscripciones_derechos_solo_servidor();
