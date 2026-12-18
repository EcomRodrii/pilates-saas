-- ROOM 58 (18-dic-2026): ajustes de protección de datos, OPT-IN POR ESTUDIO. Por defecto todo false =
-- comportamiento actual; nada cambia para los estudios existentes ni se borra historial.
--   · politica_bloquear_menores: el estudio no admite altas de menores de 18 (según fecha de nacimiento
--     SI consta; es una barrera, no una verificación de identidad).
--   · politica_salud_desactivada: el estudio no recoge datos de salud nuevos (consentimiento, valoración).
--   · politica_ia_desactivada: ninguna IA, manual ni automática, recibe datos de las clientas del estudio.
-- Solo las escribe el servidor (/api/estudio/politica-datos, propietaria): `authenticated` no tiene grant.
alter table public.studios
  add column if not exists politica_bloquear_menores boolean not null default false,
  add column if not exists politica_salud_desactivada boolean not null default false,
  add column if not exists politica_ia_desactivada boolean not null default false;

-- Defensa en profundidad del bloqueo de menores: cubre alta del panel, importación y cualquier otra vía.
-- Solo actúa en INSERT o al CAMBIAR fecha_nacimiento y solo si el estudio lo ha activado.
create or replace function public.socios_bloquear_menores()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.fecha_nacimiento is not null
     and (tg_op = 'INSERT' or new.fecha_nacimiento is distinct from old.fecha_nacimiento)
     and new.fecha_nacimiento::date > ((now() at time zone 'Europe/Madrid')::date - interval '18 years')::date
     and exists (select 1 from public.studios s where s.id = new.studio_id and s.politica_bloquear_menores) then
    raise exception 'MENOR_DE_EDAD' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

drop trigger if exists socios_bloquear_menores on public.socios;
create trigger socios_bloquear_menores
  before insert or update of fecha_nacimiento on public.socios
  for each row execute function public.socios_bloquear_menores();

revoke all on function public.socios_bloquear_menores() from public, anon, authenticated;
