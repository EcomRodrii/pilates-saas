-- Crecimiento F2: Campañas como enlaces y QR medidos.
--
-- Una campaña es un nombre, un canal y una ETIQUETA (`camp-…`) que va en el
-- enlace a la página de reservas (`/reservar/<slug>?ref=camp-…`) y en su QR.
-- No envía nada a nadie: los resultados salen de lo que la F1 ya mide con esa
-- etiqueta (`widget_eventos.origen` y `socios.origen_lead`, leídos con
-- `embudo_widget_por_origen` y `clientas_nuevas_por_origen`).
--
-- Distinta de `public.campanas` (correos del módulo Marketing, congelado por
-- MARKETING_MODULE_ENABLED): esta tabla no guarda destinatarias ni contenido.
--
-- Solo PROPIETARIO/MANAGER del propio estudio (los mismos roles que leen
-- `widget_eventos` y la función de clientas nuevas). La etiqueta no se cambia
-- después de crearla: ya puede estar impresa en un flyer, y cambiarla rompería
-- la medición. Se protege con permisos por columna (no hay UPDATE de
-- `etiqueta` ni de `studio_id`).

create table if not exists public.campanas_enlace (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null references public.studios(id) on delete cascade,
  nombre text not null check (char_length(btrim(nombre)) between 1 and 80),
  canal text not null check (canal in (
    'instagram', 'facebook', 'tiktok', 'google', 'email', 'whatsapp',
    'flyer', 'evento', 'colaboracion', 'otro'
  )),
  etiqueta text not null,
  inicio date,
  fin date,
  gasto numeric(10, 2) check (gasto is null or gasto >= 0),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint campanas_enlace_fechas check (inicio is null or fin is null or fin >= inicio),
  -- Mismo alfabeto que deja `normalizarOrigen` (lib/reservar/origen-llegada.ts)
  -- y dentro de su tope de 40: la etiqueta llega a la medición tal cual. Sin 9
  -- cifras o más: un teléfono no acaba en un enlace público.
  constraint campanas_enlace_etiqueta_formato check (etiqueta ~ '^camp-[a-z0-9-]{1,35}$' and length(regexp_replace(etiqueta, '[^0-9]', '', 'g')) < 9),
  constraint campanas_enlace_etiqueta_unica unique (studio_id, etiqueta)
);

comment on table public.campanas_enlace is
  'Crecimiento F2: campañas medidas por la etiqueta de su enlace/QR (?ref=camp-…). Sin envíos. Solo PROPIETARIO/MANAGER del estudio; la etiqueta no se actualiza.';

alter table public.campanas_enlace enable row level security;

revoke all on public.campanas_enlace from public, anon, authenticated;
grant select, insert, delete on public.campanas_enlace to authenticated;
grant update (nombre, canal, inicio, fin, gasto, actualizado_en) on public.campanas_enlace to authenticated;
grant select, insert, update, delete on public.campanas_enlace to service_role;

create policy campanas_enlace_por_estudio on public.campanas_enlace
  for all to authenticated
  using (
    studio_id = (select public.current_studio_id())
    and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER')
  )
  with check (
    studio_id = (select public.current_studio_id())
    and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER')
  );

create policy exige_doble_factor on public.campanas_enlace as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
