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
  add column if not exists politica_ia_desactivada boolean not null default false,
  -- Remesa SEPA: sin evidencia VIGENTE del mandato firmado no se genera el fichero (ver migr 20261218120100).
  add column if not exists politica_exigir_evidencia_mandato boolean not null default false;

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

-- ═══ Cierre de escrituras de SALUD por todas las vías cuando el estudio la desactiva ═══
-- Se conserva el historial (lectura, borrado y supresión por RPC SECURITY DEFINER siguen igual) y la
-- REVOCACIÓN del consentimiento. Se bloquean INSERT/UPDATE hechos por `authenticated`, `anon` o `service_role`
-- (navegador por RLS y rutas del servidor), y los consentimientos OTORGADOS nuevos, también vía RPC.
create or replace function public.estudio_salud_desactivada(p_studio text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $f$
  -- Un usuario autenticado solo puede preguntar por SU estudio (no sondea otros).
  select coalesce((
    select s.politica_salud_desactivada from public.studios s
     where s.id = p_studio
       and (coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' or s.id = (select public.current_studio_id()))
  ), false);
$f$;
revoke all on function public.estudio_salud_desactivada(text) from public, anon;
grant execute on function public.estudio_salud_desactivada(text) to authenticated, service_role;

create or replace function public.salud_bloquear_escritura()
returns trigger
language plpgsql
set search_path = ''
as $f$
begin
  if tg_table_name = 'consentimientos_salud_eventos' then
    if new.tipo = 'OTORGADO' and public.estudio_salud_desactivada(new.studio_id) then
      raise exception 'SALUD_DESACTIVADA' using errcode = 'check_violation';
    end if;
  elsif current_user in ('authenticated', 'anon', 'service_role') and public.estudio_salud_desactivada(new.studio_id) then
    raise exception 'SALUD_DESACTIVADA' using errcode = 'check_violation';
  end if;
  return new;
end;
$f$;
revoke all on function public.salud_bloquear_escritura() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['valoraciones_iniciales_salud','respuestas_cuestionario_salud','condiciones_salud','notas_progreso'] loop
    execute format('drop trigger if exists salud_bloquear_escritura on public.%I', t);
    execute format('create trigger salud_bloquear_escritura before insert or update on public.%I for each row execute function public.salud_bloquear_escritura()', t);
  end loop;
end $$;
drop trigger if exists salud_bloquear_escritura on public.consentimientos_salud_eventos;
create trigger salud_bloquear_escritura before insert on public.consentimientos_salud_eventos
  for each row execute function public.salud_bloquear_escritura();
