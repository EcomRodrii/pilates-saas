-- Cierra el hueco de liquidaciones: RLS concede DELETE a gestión del equipo y
-- el trigger anterior solo protegía algunos campos en UPDATE. La defensa vive
-- en la BD para cubrir también service_role y escrituras directas.

create or replace function public.liquidacion_instructora_proteger_cierre()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_columnas_generadas text[];
begin
  if tg_op = 'INSERT' then
    if new.estado <> 'BORRADOR' then
      raise exception 'Una liquidación debe crearse como BORRADOR';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.estado <> 'BORRADOR' then
      raise exception 'No se puede borrar una liquidación %', old.estado;
    end if;
    return old;
  end if;

  if old.estado not in ('BORRADOR', 'CONFIRMADA', 'PAGADA')
     or new.estado not in ('BORRADOR', 'CONFIRMADA', 'PAGADA') then
    raise exception 'Estado de liquidación no válido';
  end if;

  if old.estado = 'BORRADOR' then
    if new.estado = 'BORRADOR' then
      if new.confirmada_en is not null or new.confirmada_por is not null
         or new.pagada_en is not null or new.pagada_por is not null
         or new.referencia_pago is not null then
        raise exception 'Un borrador no puede llevar datos de confirmación o pago';
      end if;
      return new;
    end if;

    if new.estado = 'CONFIRMADA' then
      if new.confirmada_en is null or new.confirmada_por is null
         or new.pagada_en is not null or new.pagada_por is not null
         or new.referencia_pago is not null then
        raise exception 'La confirmación debe registrar su actor y fecha, sin datos de pago';
      end if;
      return new;
    end if;

    raise exception 'Transición de liquidación no permitida: % → %', old.estado, new.estado;
  end if;

  if old.estado = 'CONFIRMADA' and new.estado = 'PAGADA' then
    if old.pagada_en is not null or old.pagada_por is not null or old.referencia_pago is not null
       or new.pagada_en is null or new.pagada_por is null then
      raise exception 'El pago debe registrarse una sola vez con actor y fecha';
    end if;
    -- Solo se pueden añadir los datos del pago al hacer CONFIRMADA → PAGADA.
    -- La comparación incluye todas las columnas para proteger también columnas
    -- económicas/auditables añadidas en migraciones futuras.
    -- PostgreSQL recalcula GENERATED ALWAYS después de los triggers BEFORE;
    -- en este punto `NEW.total_eur` aún difiere aunque sus inputs no cambiaron.
    -- Excluimos solo columnas generadas por la BD, nunca columnas normales.
    select coalesce(array_agg(a.attname::text), '{}'::text[])
      into v_columnas_generadas
      from pg_attribute a
     where a.attrelid = tg_relid and a.attnum > 0 and not a.attisdropped and a.attgenerated <> '';
    if (to_jsonb(new) - (array['estado', 'pagada_en', 'pagada_por', 'referencia_pago'] || v_columnas_generadas))
       is distinct from
       (to_jsonb(old) - (array['estado', 'pagada_en', 'pagada_por', 'referencia_pago'] || v_columnas_generadas)) then
      raise exception 'No se pueden modificar los datos de una liquidación confirmada';
    end if;
    return new;
  end if;

  if new.estado = old.estado and to_jsonb(new) = to_jsonb(old) then
    return new;
  end if;

  if old.estado = 'PAGADA' then
    raise exception 'Una liquidación pagada es inmutable';
  end if;
  if old.estado = 'CONFIRMADA' and new.estado = 'CONFIRMADA' then
    raise exception 'No se pueden modificar los datos de una liquidación confirmada';
  end if;
  raise exception 'Transición o modificación de liquidación no permitida: % → %', old.estado, new.estado;
end;
$$;

revoke all on function public.liquidacion_instructora_proteger_cierre() from public, anon, authenticated, service_role;

drop trigger if exists trg_liquidacion_instructora_proteger_cierre on public.liquidaciones_instructoras;
create trigger trg_liquidacion_instructora_proteger_cierre
  before insert or update or delete on public.liquidaciones_instructoras
  for each row execute function public.liquidacion_instructora_proteger_cierre();

do $$
begin
  if not exists (
    select 1 from pg_trigger
     where tgrelid = 'public.liquidaciones_instructoras'::regclass
       and tgname = 'trg_liquidacion_instructora_proteger_cierre'
       and not tgisinternal
       and (tgtype & 4) = 4
       and (tgtype & 8) = 8
       and (tgtype & 16) = 16
  ) then
    raise exception 'El trigger de liquidaciones no protege INSERT, UPDATE y DELETE';
  end if;
  if not has_table_privilege('service_role', 'public.liquidaciones_instructoras', 'DELETE')
     or not has_table_privilege('service_role', 'public.liquidaciones_instructoras', 'UPDATE') then
    raise exception 'service_role debe conservar sus permisos operativos sobre liquidaciones';
  end if;
end $$;
