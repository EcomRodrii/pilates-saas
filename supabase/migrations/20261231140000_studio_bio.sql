-- Tentare Bio: la página «enlace en bio» de un estudio, con borrador y publicado.
-- ⚠️ SIN APLICAR en producción. La funcionalidad va apagada (BIO_ESTUDIO).
--
-- Tabla propia: en `studio_theme`, publicar el tema desde otro editor publicaría
-- de paso el borrador de Bio; el layout se comparte entre las sedes de una cadena.
--
-- La leen y escriben solo las rutas de servidor (service_role), que comprueban
-- sesión, rol e interruptor: RLS encendida y sin políticas permisivas.
--
-- Reversible: drop table public.studio_bio; y borrar el bucket `bio-media`.

create table if not exists public.studio_bio (
  studio_id text primary key references public.studios(id) on delete cascade,
  borrador jsonb not null default '{}'::jsonb,
  publicado jsonb,
  actualizado_en timestamptz not null default now(),
  publicado_en timestamptz
);

comment on table public.studio_bio is 'Tentare Bio: borrador y publicado de la página de enlaces del estudio. Solo service_role.';

alter table public.studio_bio enable row level security;
-- Verificación en dos pasos del equipo: toda tabla de public con RLS lleva esta política restrictiva.
create policy exige_doble_factor on public.studio_bio as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
revoke all on public.studio_bio from public, anon, authenticated;
grant select, insert, update, delete on public.studio_bio to service_role;

-- Imágenes y vídeo de fondo. Lectura pública por URL; suben y borran solo la
-- propietaria y la gerencia, y solo en la carpeta de su estudio. Sin SVG.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bio-media', 'bio-media', true, 8388608, array['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm'])
on conflict (id) do nothing;

drop policy if exists bio_media_del_estudio on storage.objects;
create policy bio_media_del_estudio on storage.objects
  for all to authenticated
  using (
    bucket_id = 'bio-media'
    and (storage.foldername(name))[1] = (select public.current_studio_id())
    and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER')
  )
  with check (
    bucket_id = 'bio-media'
    and (storage.foldername(name))[1] = (select public.current_studio_id())
    and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER')
  );
