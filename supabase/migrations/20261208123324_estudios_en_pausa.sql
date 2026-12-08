-- Estudios en pausa por abandono (decisión del fundador, 8-dic-2026): si nadie del equipo entra en 30 días,
-- el estudio sale del buscador de la app y no acepta reservas ni compras públicas, para que una alumna no
-- pague a un estudio que ya no mira Tentare. Vuelve solo en cuanto alguien entra. Se avisa a los 21 días.
--
-- · Quien PAGA nunca entra en pausa (decisión del 16-oct), ni un estudio de demostración.
-- · Solo cuenta el EQUIPO: la actividad de alumnas (app, reservas) no demuestra que haya nadie al otro lado.
-- · Los días de «Cierre del centro» no cuentan.
-- · Nadie entra en pausa antes del 18-dic-2026: los que ya llevaban 30 días tienen su aviso antes.
alter table public.estudio_marcas_uso add column if not exists pausa_avisada_dia date;

create or replace function public.estudios_en_pausa(p_studio_id text default null, p_hoy date default public.hoy_estudio())
returns table (studio_id text, ultima_actividad date, dias integer, en_pausa boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with candidatos as (
    select st.id, st.cadena_id, st.owner_auth_user_id, (st.creado_en at time zone 'Europe/Madrid')::date as alta
      from public.studios st
      left join public.cadenas ca on ca.id = st.cadena_id
     where (p_studio_id is null or st.id = p_studio_id)
       and not coalesce(st.es_demo, false)
       and not public.paga_plan(st.subscription_status, st.subscription_id)
       and not (ca.id is not null and public.paga_plan(ca.subscription_status, ca.subscription_id))
  ),
  ultima as (
    select c.id, greatest(
             c.alta,
             (select (max(f.ultima) at time zone 'Europe/Madrid')::date
                from public.senales_actividad_real(c.id, p_hoy) f
               where f.fuente not in ('app', 'reservas')),
             -- La sesión abierta del equipo: cuenta aunque no se toque nada.
             (select (max(greatest(u.last_sign_in_at, se.updated_at, se.refreshed_at at time zone 'UTC')) at time zone 'Europe/Madrid')::date
                from auth.users u
                left join auth.sessions se on se.user_id = u.id
               where u.id = c.owner_auth_user_id
                  or u.id in (select i.auth_user_id from public.instructores i where i.studio_id = c.id and i.activo))
           ) as dia
      from candidatos c
  ),
  sin_uso as (
    select u.id, u.dia, (p_hoy - u.dia) - (
             select count(distinct ce.primero + d.n)::integer
               from (select greatest(ci.desde, u.dia + 1) as primero, least(ci.hasta, ci.desde + 364, p_hoy) as ultimo
                       from public.cierres_estudio ci where ci.studio_id = u.id) as ce
              cross join lateral generate_series(0, ce.ultimo - ce.primero) as d(n)
           ) as dias
      from ultima u
  )
  select s.id, s.dia, s.dias, (s.dias >= 30 and p_hoy >= date '2026-12-18')
    from sin_uso s
   where s.dias >= 21;
$$;

revoke execute on function public.estudios_en_pausa(text, date) from public, anon, authenticated;
grant execute on function public.estudios_en_pausa(text, date) to service_role;
