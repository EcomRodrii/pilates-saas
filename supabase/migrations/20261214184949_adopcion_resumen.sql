-- Resumen de adopción para /interno: eventos de `activacion_eventos` agregados por tipo y clave en una ventana de
-- días, sin salir nunca una fila de una persona (solo cuentas). Solo service_role; la ruta de /interno comprueba el
-- permiso. Solo cuenta estudios del alta nueva (como `senales_recuperacion`): demos, cadenas y equipo, fuera.
create or replace function public.adopcion_eventos(p_dias integer default 30)
returns table (tipo text, clave text, eventos bigint, estudios bigint, personas bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.tipo, e.clave, count(*), count(distinct e.studio_id), count(distinct e.usuario_id)
  from public.activacion_eventos e
  join public.studios s on s.id = e.studio_id
  join public.altas_estudio a on a.auth_user_id = s.owner_auth_user_id
  where e.dia >= public.hoy_estudio() - greatest(1, least(coalesce(p_dias, 30), 365))
    and a.version in ('v2', 'v2_prueba')
    and s.cadena_id is null
    and coalesce(s.es_demo, false) is false
  group by e.tipo, e.clave
  order by 3 desc
  limit 500;
$$;

revoke execute on function public.adopcion_eventos(integer) from public;
revoke execute on function public.adopcion_eventos(integer) from anon;
revoke execute on function public.adopcion_eventos(integer) from authenticated;
grant execute on function public.adopcion_eventos(integer) to service_role;
