-- Recuperación automática de estudios nuevos atascados (14-dic-2026).
--
-- Un estudio del alta nueva con una tarea clave pendiente y 24 h sin actuar recibe UN correo contextual
-- (lib/activacion/recuperacion-servidor.ts, colgado del cron horario `notif-trial`: sin cron nuevo).
--
-- · `recuperacion_casos`: el caso y su historial de comunicación. UNA fila por estudio, tipo de bloqueo y canal:
--   el mismo mensaje no se repite nunca (la clave única es la reclamación ANTES de enviar: dos pasadas a la vez
--   no mandan dos correos). Estados: pendiente → enviado → entregado | fallido; o cancelado. `resuelto_en`
--   dice cuándo volvió la persona o resolvió la tarea. Sin cuerpo del correo ni datos personales.
-- · `recuperacion_pausas`: pausa manual de las automatizaciones de UN estudio, desde /interno.
-- · El interruptor GLOBAL vive en `ajustes_plataforma` (`recuperacion_automatica` = {"activa": bool}). Nace
--   APAGADO: no sale ningún correo hasta que el fundador lo enciende.
-- · `senales_recuperacion()`: lo que mira el servidor aunque nadie esté conectado. «Última acción» = acciones
--   reales (clase, reserva, clienta, hitos del embudo), nunca una visita (`panel_abierto`).
--
-- Solo service_role. Aditiva, sin datos que migrar.
create table if not exists public.recuperacion_casos (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null references public.studios(id) on delete cascade,
  tipo_bloqueo text not null check (tipo_bloqueo in ('sin_primera_clase', 'sin_bases', 'sin_tarifas', 'app_sin_publicar', 'sin_reservas')),
  canal text not null check (canal in ('email', 'whatsapp')),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'entregado', 'fallido', 'cancelado')),
  tarea text not null check (char_length(tarea) <= 120),
  motivo text not null check (char_length(motivo) <= 200),
  horas_sin_actividad integer not null check (horas_sin_actividad >= 0),
  ultima_pantalla text check (ultima_pantalla is null or ultima_pantalla ~ '^[a-z0-9/_.?=&#-]{1,80}$'),
  mensaje_id text,
  error text check (error is null or char_length(error) <= 200),
  creado_en timestamptz not null default now(),
  enviado_en timestamptz,
  entregado_en timestamptz,
  -- Cuándo dejó de hacer falta: volvió, o la tarea ya está hecha.
  resuelto_en timestamptz,
  resolucion text check (resolucion is null or resolucion in ('volvio', 'tarea_hecha', 'manual')),
  -- Gestión manual desde /interno.
  gestion text check (gestion is null or gestion in ('contactada', 'aplazada', 'cerrada')),
  aplazada_hasta date,
  gestion_en timestamptz,
  gestion_por uuid,
  unique (studio_id, tipo_bloqueo, canal),
  check ((gestion = 'aplazada') = (aplazada_hasta is not null))
);
create index if not exists recuperacion_casos_estudio_idx on public.recuperacion_casos (studio_id, creado_en desc);
create index if not exists recuperacion_casos_mensaje_idx on public.recuperacion_casos (mensaje_id) where mensaje_id is not null;

create table if not exists public.recuperacion_pausas (
  studio_id text primary key references public.studios(id) on delete cascade,
  creado_en timestamptz not null default now(),
  por uuid
);

alter table public.recuperacion_casos enable row level security;
alter table public.recuperacion_pausas enable row level security;
revoke all on public.recuperacion_casos, public.recuperacion_pausas from public, anon, authenticated;
grant select, insert, update, delete on public.recuperacion_casos, public.recuperacion_pausas to service_role;
create policy exige_doble_factor on public.recuperacion_casos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.recuperacion_pausas as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

insert into public.ajustes_plataforma (clave, valor)
values ('recuperacion_automatica', '{"activa": false}'::jsonb)
on conflict (clave) do nothing;

-- Una fila por estudio del alta nueva (v2 / v2_prueba), sin demos ni sedes de cadena ni cuentas del equipo.
create or replace function public.senales_recuperacion(p_studio_id text default null)
returns table (
  studio_id text,
  nombre text,
  owner_auth_user_id uuid,
  alta_en timestamptz,
  tiene_sala boolean,
  tiene_instructora boolean,
  tiene_tipo_clase boolean,
  tiene_clase boolean,
  tiene_tarifa boolean,
  tiene_clientas boolean,
  marca_personalizada boolean,
  enlace_compartido boolean,
  reservas_total integer,
  reservas_30d integer,
  ultima_accion timestamptz,
  ultima_pantalla text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    s.nombre,
    s.owner_auth_user_id,
    a.iniciada_en,
    exists (select 1 from public.salas x where x.studio_id = s.id),
    exists (select 1 from public.instructores x where x.studio_id = s.id),
    exists (select 1 from public.tipos_clase x where x.studio_id = s.id),
    exists (select 1 from public.sesiones x where x.studio_id = s.id),
    exists (select 1 from public.planes_tarifa x where x.studio_id = s.id and x.activo is true and x.precio > 0),
    exists (select 1 from public.socios x where x.studio_id = s.id),
    (s.logo_url is not null or s.color_primario is not null),
    exists (select 1 from public.embudo_alta e where e.studio_id = s.id and e.paso = 'enlace_compartido'),
    (select count(*)::int from public.reservas r where r.studio_id = s.id and r.estado <> 'LISTA_ESPERA'),
    (select count(*)::int from public.reservas r where r.studio_id = s.id and r.estado <> 'LISTA_ESPERA' and r.creado_en >= now() - interval '30 days'),
    greatest(
      s.creado_en,
      (select max(x.creado_en) from public.sesiones x where x.studio_id = s.id),
      (select max(x.creado_en) from public.reservas x where x.studio_id = s.id),
      (select max(x.fecha_alta) from public.socios x where x.studio_id = s.id),
      (select max(e.ocurrido_en) from public.embudo_alta e where e.studio_id = s.id and e.paso <> 'panel_abierto')
    ),
    (select v.clave from public.activacion_eventos v where v.studio_id = s.id and v.tipo = 'visita'
       order by v.ocurrido_en desc limit 1)
  from public.studios s
  join public.altas_estudio a on a.auth_user_id = s.owner_auth_user_id
  where a.version in ('v2', 'v2_prueba')
    and s.cadena_id is null
    and coalesce(s.es_demo, false) is false
    and s.suspendido_en is null
    and (p_studio_id is null or s.id = p_studio_id)
    and not exists (select 1 from public.plataforma_admin pa where pa.auth_user_id = s.owner_auth_user_id);
$$;

revoke execute on function public.senales_recuperacion(text) from public;
revoke execute on function public.senales_recuperacion(text) from anon;
revoke execute on function public.senales_recuperacion(text) from authenticated;
grant execute on function public.senales_recuperacion(text) to service_role;
