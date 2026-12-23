-- Invitación a publicar una reseña de TENTARE (el SaaS), y su embudo medible.
--
-- No confundir con `valoraciones` (lo que las alumnas opinan de su estudio) ni con la
-- valoración nativa de la app en iOS: esto es la persona TITULAR del estudio contando
-- en G2/Capterra/GetApp cómo le va con el programa.
--
-- Reglas que fija el esquema, no solo la pantalla:
--   · Una fila por TITULAR (`unique (titular_id)`), no por estudio: quien tiene tres
--     estudios recibe una sola invitación.
--   · Una invitación y un recordatorio: dos fechas, no un contador que pueda crecer.
--   · Se elige a quién preguntar por USO (antigüedad, reservas, días distintos con
--     reservas). La función no lee notas, tickets, premios ni importes: pedir reseñas
--     solo a quien va contento lo prohíben las normas de G2 y Trustpilot.
--   · Las reservas que crea sola una clase fija (`res-pf-…`) no son uso hasta que alguien
--     pasa lista: si no, un estudio abandonado acabaría siendo elegible.
--   · Quien ahora no puede entrar al panel (suspendido, prueba caducada, gratis cerrado,
--     contrato terminado) espera: si recupera el acceso, entra en la siguiente pasada.
--   · Fuera las demos y el equipo de Tentare (G2 no admite reseñas de empleados).
--   · Un clic es un clic. Lo publicado se apunta aparte (`resenas_saas_recuentos`), a
--     mano y con el enlace donde se ve.
--
-- Datos: ni nombre, ni email, ni nota, ni texto. `titular_id` y `studio_id` pasan a NULL
-- si se borra la cuenta o el estudio, cada uno el suyo: borrados los dos, queda solo la cifra.
--
-- Solo servidor (service_role): RLS activa sin ninguna política que abra y sin permisos para el navegador.
--
-- REVERSIÓN: drop function public.resenas_saas_invitar_elegibles(integer, integer, integer);
--            drop table public.resenas_saas_recuentos, public.resenas_saas_invitaciones;

create table public.resenas_saas_invitaciones (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid unique references auth.users(id) on delete set null,
  studio_id text references public.studios(id) on delete set null,
  elegible_en timestamptz,
  mostrada_en timestamptz,
  recordatorio_en timestamptz,
  pospuesta_en timestamptz,
  baja_en timestamptz,
  clic_en timestamptz,
  clic_plataforma text,
  clic_origen text,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  constraint resenas_saas_recordatorio_tras_invitacion check (recordatorio_en is null or mostrada_en is not null),
  constraint resenas_saas_clic_completo check (
    (clic_en is null and clic_plataforma is null and clic_origen is null)
    or (clic_en is not null and clic_plataforma is not null and clic_origen is not null)
  ),
  constraint resenas_saas_clic_plataforma_check check (clic_plataforma in ('g2', 'capterra', 'getapp', 'softwareadvice', 'trustpilot')),
  constraint resenas_saas_clic_origen_check check (clic_origen in ('invitacion', 'ayuda'))
);
create index resenas_saas_invitaciones_studio_idx on public.resenas_saas_invitaciones (studio_id);

comment on table public.resenas_saas_invitaciones is
  'Invitación a reseñar Tentare en plataformas externas. Una fila por titular (no por estudio). Solo servidor.';
comment on column public.resenas_saas_invitaciones.elegible_en is
  'Cuándo cumplió los mínimos de uso. NULL = la fila nació de un clic en la Ayuda antes de que se le invitara.';
comment on column public.resenas_saas_invitaciones.clic_en is
  'Abrió el sitio de reseñas. NO significa que la publicara.';

create table public.resenas_saas_recuentos (
  id uuid primary key default gen_random_uuid(),
  plataforma text not null,
  total integer not null,
  nota numeric(2, 1),
  evidencia_url text not null,
  comprobado_en timestamptz not null default now(),
  comprobado_por uuid references auth.users(id) on delete set null,
  constraint resenas_saas_recuentos_plataforma_check check (plataforma in ('g2', 'capterra', 'getapp', 'softwareadvice', 'trustpilot')),
  constraint resenas_saas_recuentos_total_check check (total between 0 and 100000),
  constraint resenas_saas_recuentos_nota_check check (nota between 0 and 5),
  constraint resenas_saas_recuentos_evidencia_check check (evidencia_url ~ '^https://' and length(evidencia_url) <= 500)
);
create index resenas_saas_recuentos_plataforma_idx on public.resenas_saas_recuentos (plataforma, comprobado_en desc);
create index resenas_saas_recuentos_por_idx on public.resenas_saas_recuentos (comprobado_por);

comment on table public.resenas_saas_recuentos is
  'Reseñas publicadas que alguien del equipo ha VISTO en la plataforma, con el enlace. Es lo único que cuenta como publicado.';

alter table public.resenas_saas_invitaciones enable row level security;
alter table public.resenas_saas_recuentos enable row level security;
-- La restrictiva de doble factor que lleva toda tabla del repo. Sin ninguna permisiva, no abre nada.
create policy exige_doble_factor on public.resenas_saas_invitaciones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.resenas_saas_recuentos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
-- También a service_role: por defecto lo tiene todo, y un recuento no se edita ni se borra, se apunta otro.
revoke all on table public.resenas_saas_invitaciones, public.resenas_saas_recuentos from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.resenas_saas_invitaciones to service_role;
grant select, insert on table public.resenas_saas_recuentos to service_role;

-- Crea la fila de cada titular que cumple los mínimos y aún no la tiene. Idempotente. Los umbrales los pasa
-- quien llama (lib/growth/invitacion-resena.ts), para que haya un solo sitio donde cambiarlos.
create function public.resenas_saas_invitar_elegibles(
  p_dias_de_uso integer, p_reservas integer, p_dias_con_reservas integer
) returns table (studio_id text)
language sql
security invoker
set search_path = ''
as $$
  insert into public.resenas_saas_invitaciones as i (titular_id, studio_id, elegible_en)
  select distinct on (s.owner_auth_user_id) s.owner_auth_user_id, s.id, now()
    from public.studios s
    cross join lateral (
      select count(*) as reservas,
             count(distinct ((case when r.id like 'res-pf-%' then r.check_in_en else r.creado_en end)
                             at time zone 'Europe/Madrid')::date) as dias
        from public.reservas r
       where r.studio_id = s.id
         and r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')
         and (r.id not like 'res-pf-%'
              or (r.check_in_en is not null and r.asistencia_origen is distinct from 'SISTEMA'))
    ) uso
   where s.owner_auth_user_id is not null
     and s.creado_en <= now() - make_interval(days => p_dias_de_uso)
     and not coalesce(s.es_demo, false)
     and s.suspendido_en is null
     and s.supresion_pedida_en is null
     and s.contrato_terminado_en is null
     and coalesce(s.subscription_status, '') not in ('gratis_cerrado', 'trial_expirado')
     and uso.reservas >= p_reservas
     and uso.dias >= p_dias_con_reservas
     and exists (select 1 from public.sesiones x where x.studio_id = s.id)
     and exists (select 1 from public.socios x where x.studio_id = s.id)
     and exists (select 1 from public.planes_tarifa x where x.studio_id = s.id)
     and not exists (select 1 from public.plataforma_admin a where a.auth_user_id = s.owner_auth_user_id)
     and not exists (select 1 from public.resenas_saas_invitaciones ya where ya.titular_id = s.owner_auth_user_id)
   order by s.owner_auth_user_id, uso.reservas desc, s.id
  on conflict (titular_id) do nothing
  returning i.studio_id;
$$;

revoke all on function public.resenas_saas_invitar_elegibles(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.resenas_saas_invitar_elegibles(integer, integer, integer) to service_role;
