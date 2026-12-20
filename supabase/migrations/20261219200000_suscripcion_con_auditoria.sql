-- ─────────────────────────────────────────────────────────────────────────────
-- Alta de suscripción y su auditoría, en UNA transacción (20-dic-2026).
--
-- La cortesía y el alta con la matrícula eximida solo existen de verdad si queda
-- constancia de quién, cuándo y por qué. Escritas por separado desde el servidor
-- podían quedar a medias en los dos sentidos:
--   · alta guardada y auditoría perdida (cortesía o exención sin rastro);
--   · auditoría escrita y alta fallida (exención de un plan que no existe).
-- Aquí, si cualquiera de las dos falla, no se guarda ninguna.
--
-- Las filas las arma el servidor (`lib/billing/cortesia-servidor.ts`: permiso,
-- motivo, estudio de la sesión; `filaDeAuditoriaServidor` para la auditoría). La
-- función solo comprueba que la auditoría es de ESA suscripción y las inserta con
-- las columnas que trae cada objeto (las demás toman su valor por defecto). Los
-- triggers de `suscripciones` (cupo de altas, cortesía solo servidor) se aplican
-- igual. Solo service_role: el navegador no puede escribir auditoría a su gusto.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.insertar_suscripcion_con_auditoria(p_suscripcion jsonb, p_auditoria jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cols text;
begin
  if jsonb_typeof(p_suscripcion) is distinct from 'object' or jsonb_typeof(p_auditoria) is distinct from 'object' then
    raise exception 'entrada no válida' using errcode = '22023';
  end if;
  if coalesce(p_suscripcion ->> 'id', '') = '' or coalesce(p_suscripcion ->> 'studio_id', '') = ''
     or p_auditoria ->> 'tabla' is distinct from 'suscripciones'
     or p_auditoria ->> 'fila_id' is distinct from p_suscripcion ->> 'id'
     or p_auditoria ->> 'studio_id' is distinct from p_suscripcion ->> 'studio_id'
     or p_auditoria ->> 'socio_id' is distinct from p_suscripcion ->> 'socio_id'
     or coalesce(p_auditoria -> 'contexto' ->> 'accion', '') = '' then
    raise exception 'la auditoría no corresponde a la suscripción' using errcode = '22023';
  end if;

  select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_suscripcion) as t(k);
  execute format('insert into public.suscripciones (%s) select %s from jsonb_populate_record(null::public.suscripciones, $1)', v_cols, v_cols)
    using p_suscripcion;

  select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_auditoria) as t(k);
  execute format('insert into public.auditoria_estudio (%s) select %s from jsonb_populate_record(null::public.auditoria_estudio, $1)', v_cols, v_cols)
    using p_auditoria;
end;
$function$;

revoke all on function public.insertar_suscripcion_con_auditoria(jsonb, jsonb) from public;
revoke all on function public.insertar_suscripcion_con_auditoria(jsonb, jsonb) from anon;
revoke all on function public.insertar_suscripcion_con_auditoria(jsonb, jsonb) from authenticated;
grant execute on function public.insertar_suscripcion_con_auditoria(jsonb, jsonb) to service_role;

do $verifica$
declare
  f constant regprocedure := 'public.insertar_suscripcion_con_auditoria(jsonb, jsonb)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
    raise exception 'insertar_suscripcion_con_auditoria es ejecutable desde el cliente';
  end if;
  if not has_function_privilege('service_role', f, 'EXECUTE') then
    raise exception 'insertar_suscripcion_con_auditoria no es ejecutable por service_role';
  end if;
end
$verifica$;
