-- `mis_estudios()` ofrecía los estudios donde la persona está de baja. La baja solo pone
-- `instructores.activo = false` y conserva `auth_user_id`; `current_studio_id()` y `current_rol()`
-- ya la descartan (0130), pero esta lista no. El selector de sede la enseñaba, al elegirla decía
-- «Ahora estás en X» y el servidor resolvía otro estudio, donde caía lo que se guardase.
--
-- Mismo criterio que 0130: `coalesce(activo, true)`, solo una baja explícita quita el estudio. La
-- rama de la propietaria (`owner_auth_user_id`) no se toca: conserva el suyo aunque su ficha de
-- equipo esté de baja.
--
-- Solo cambian esas dos condiciones. Firma, columnas y permisos son los de 20260731004517;
-- `create or replace` conserva los permisos y se repiten explícitos. No toca datos.
-- Orden respecto al código: indiferente.
-- Reversión: volver a crear la función con la definición de 20260731004517.
create or replace function public.mis_estudios() returns table(id text, nombre text, slug text, ciudad text, rol text)
  language sql stable security definer
  set search_path to 'public', 'pg_temp' as $$
  select s.id, s.nombre, s.slug, s.ciudad,
    coalesce(
      case when s.owner_auth_user_id = auth.uid() then 'PROPIETARIO' end,
      (select i.rol from public.instructores i
        where i.studio_id = s.id and i.auth_user_id = auth.uid() and coalesce(i.activo, true) limit 1)
    ) as rol
  from public.studios s
  where s.owner_auth_user_id = auth.uid()
     or exists (select 1 from public.instructores i
                 where i.studio_id = s.id and i.auth_user_id = auth.uid() and coalesce(i.activo, true));
$$;

revoke all on function public.mis_estudios() from public, anon;
grant execute on function public.mis_estudios() to authenticated, service_role, postgres;
