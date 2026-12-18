-- ROOM 58 (18-dic-2026): ninguna alta de menores. Defensa en profundidad: la comprueban las rutas
-- (checkout, importación) y esta BD, que cubre también el alta del panel y cualquier otra vía.
-- Solo actúa en INSERT o al CAMBIAR fecha_nacimiento: las fichas existentes con otra edad no se tocan.
-- Sin fecha no se puede saber: no bloquea (la declaración de edad es una decisión de producto pendiente).
-- Edad mínima repetida en lib/politica-datos.ts (EDAD_MINIMA_ALTA).
create or replace function public.socios_bloquear_menores()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.fecha_nacimiento is not null
     and (tg_op = 'INSERT' or new.fecha_nacimiento is distinct from old.fecha_nacimiento)
     and new.fecha_nacimiento::date > ((now() at time zone 'Europe/Madrid')::date - interval '18 years')::date then
    raise exception 'MENOR_DE_EDAD' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

drop trigger if exists socios_bloquear_menores on public.socios;
create trigger socios_bloquear_menores
  before insert or update of fecha_nacimiento on public.socios
  for each row execute function public.socios_bloquear_menores();
