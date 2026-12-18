-- ROOM 58 (18-dic-2026): alta MANUAL (Clientes, caja) con el control de menores activado.
-- El navegador del equipo inserta en `socios` sin pasar por ninguna ruta del servidor, y el trigger anterior solo
-- rechazaba una fecha de menor CONOCIDA: un alta sin fecha entraba. Ahora, solo si el estudio activó
-- `politica_bloquear_menores` y la inserta una sesión `authenticated` (el equipo), una ficha sin fecha de nacimiento
-- exige que el equipo CONFIRME la mayoría de edad en el propio insert.
--   · fecha válida: manda la fecha (menor → MENOR_DE_EDAD; mayor → entra).
--   · sin fecha y confirmación `true` → entra; `false` → MENOR_DE_EDAD; sin confirmación → EDAD_NO_DECLARADA.
-- Las rutas del servidor (`service_role`: portal, checkout, importación, API v1) aplican la misma regla en su código
-- (lib/politica-datos.ts) y no pasan por aquí. Política apagada: nada cambia.
-- Es una declaración del equipo, NO una verificación de identidad ni de edad. La confirmación viaja en el propio
-- insert como la clave reservada `__edad_declarada_equipo` de `campos_extra` (sin columna nueva ni grants nuevos) y
-- el trigger la QUITA siempre: no se guarda ni queda en la ficha.

create or replace function public.socios_bloquear_menores()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_activa boolean;
  v_rol text := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role';
  v_declara boolean := case lower(coalesce(new.campos_extra ->> '__edad_declarada_equipo', '')) when 'true' then true when 'false' then false else null end;
begin
  -- Nunca se guarda: es solo lo que dice el equipo en este insert.
  new.campos_extra := coalesce(new.campos_extra, '{}'::jsonb) - '__edad_declarada_equipo';
  select s.politica_bloquear_menores into v_activa from public.studios s where s.id = new.studio_id;
  if not coalesce(v_activa, false) then
    return new;
  end if;
  if new.fecha_nacimiento is not null
     and (tg_op = 'INSERT' or new.fecha_nacimiento is distinct from old.fecha_nacimiento) then
    if new.fecha_nacimiento::date > ((now() at time zone 'Europe/Madrid')::date - interval '18 years')::date then
      raise exception 'MENOR_DE_EDAD' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  -- Sin fecha: solo el alta manual del equipo exige confirmación (el servidor lo hace en su código).
  if tg_op = 'INSERT' and new.fecha_nacimiento is null and v_rol = 'authenticated' then
    if v_declara is distinct from true then
      raise exception '%', case when v_declara is false then 'MENOR_DE_EDAD' else 'EDAD_NO_DECLARADA' end
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function public.socios_bloquear_menores() from public, anon, authenticated;
