-- Tentare Bio: la página «enlace en bio» de un estudio, con borrador y publicado.
-- ⚠️ SIN APLICAR en producción. La funcionalidad va apagada (BIO_ESTUDIO).
--
-- Tabla propia: en `studio_theme`, publicar el tema desde otro editor publicaría
-- de paso el borrador de Bio; el layout se comparte entre las sedes de una cadena.
--
-- La leen y escriben solo las rutas de servidor (service_role), que comprueban
-- sesión, rol e interruptor: RLS encendida y sin políticas permisivas.
--
-- Reversible: drop table public.studio_bio; cron.unschedule('bio-limpiar'); y borrar los buckets `bio-media` y
-- `bio-borrador`.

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

-- Imágenes y vídeo. `bio-borrador` es PRIVADO: ahí sube el estudio mientras edita. `bio-media` es público y solo
-- lo escribe el servidor al publicar (service_role), así que no lleva ninguna política. Sin SVG.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('bio-borrador', 'bio-borrador', false, 8388608, array['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm']),
  ('bio-media', 'bio-media', true, 8388608, array['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm'])
on conflict (id) do nothing;

-- Sube, lee y borra solo la propietaria o la gerencia, y solo en la carpeta de su estudio. Y solo en los estudios
-- del piloto: BIO_ESTUDIO apaga las rutas, pero la subida va directa a Storage. Ampliar = migración nueva que añada
-- el estudio a la lista, además de ponerlo en BIO_ESTUDIO.
drop policy if exists bio_borrador_del_estudio on storage.objects;
create policy bio_borrador_del_estudio on storage.objects
  for all to authenticated
  using (
    bucket_id = 'bio-borrador'
    and (storage.foldername(name))[1] = (select public.current_studio_id())
    and (select public.current_studio_id()) = any (array['studio-1'])
    and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER')
  )
  with check (
    bucket_id = 'bio-borrador'
    and (storage.foldername(name))[1] = (select public.current_studio_id())
    and (select public.current_studio_id()) = any (array['studio-1'])
    and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER')
  );

-- Limpieza de lo que ya no cita nadie (app/api/cron/bio-limpiar). Sin archivos no se llama a Vercel.
select cron.unschedule('bio-limpiar')
 where exists (select 1 from cron.job where jobname = 'bio-limpiar');
select cron.schedule(
  'bio-limpiar',
  '17 * * * *',
  $$
  select net.http_post(
    url := 'https://www.tentare.app/api/cron/bio-limpiar',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  )
  where exists (select 1 from storage.objects where bucket_id in ('bio-media', 'bio-borrador'));
  $$
);
