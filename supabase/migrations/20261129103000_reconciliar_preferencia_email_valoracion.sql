-- La migración histórica 20261128140100 no consta en el historial remoto y
-- su efecto faltaba en public.studios. Reproducimos el DDL como una migración
-- forward-only e idempotente; nunca reescribimos ni reparamos el historial.
alter table public.studios
  add column if not exists pedir_valoracion_por_email boolean not null default true;

comment on column public.studios.pedir_valoracion_por_email is
  'Si true, el correo automático invita a valorar cada clase asistida. Apagado solo afecta esos emails, no los avisos de la app.';

grant update (pedir_valoracion_por_email) on public.studios to authenticated;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'studios'
       and column_name = 'pedir_valoracion_por_email'
       and is_nullable = 'NO' and column_default like '%true%'
  ) then
    raise exception 'No quedó creada la preferencia de email de valoraciones';
  end if;
  if not has_column_privilege('authenticated', 'public.studios', 'pedir_valoracion_por_email', 'UPDATE') then
    raise exception 'authenticated no puede actualizar la preferencia de email';
  end if;
end $$;
