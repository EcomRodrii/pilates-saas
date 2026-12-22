-- Una liquidación CONFIRMADA vuelve a poder marcarse para revisión.
--
-- 20261129100000 rechazaba cualquier cambio en una confirmada, también
-- `requiere_revision` y `revision_motivo`. Las escribe el servidor cuando se
-- devuelve una penalización ya repartida en ella
-- (lib/equipo/liquidacion-penalizacion-revertida.ts): sin la marca, la
-- propietaria podía pagarla sin enterarse.
--
-- Solo cambia la rama CONFIRMADA → CONFIRMADA: esas dos columnas sí; importes,
-- cálculo y rastro de confirmación y pago, no. El resto es igual.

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

  -- PostgreSQL calcula las columnas GENERATED ALWAYS después de los triggers
  -- BEFORE: aquí `new.total_eur` difiere aunque sus sumandos no cambien. Se
  -- excluyen de las comparaciones solo las generadas, nunca columnas normales.
  select coalesce(array_agg(a.attname::text), '{}'::text[])
    into v_columnas_generadas
    from pg_attribute a
   where a.attrelid = tg_relid and a.attnum > 0 and not a.attisdropped and a.attgenerated <> '';

  if old.estado = 'CONFIRMADA' and new.estado = 'PAGADA' then
    if old.pagada_en is not null or old.pagada_por is not null or old.referencia_pago is not null
       or new.pagada_en is null or new.pagada_por is null then
      raise exception 'El pago debe registrarse una sola vez con actor y fecha';
    end if;
    -- Solo se pueden añadir los datos del pago al hacer CONFIRMADA → PAGADA.
    -- La comparación incluye todas las columnas para proteger también columnas
    -- económicas/auditables añadidas en migraciones futuras.
    if (to_jsonb(new) - (array['estado', 'pagada_en', 'pagada_por', 'referencia_pago'] || v_columnas_generadas))
       is distinct from
       (to_jsonb(old) - (array['estado', 'pagada_en', 'pagada_por', 'referencia_pago'] || v_columnas_generadas)) then
      raise exception 'No se pueden modificar los datos de una liquidación confirmada';
    end if;
    return new;
  end if;

  if old.estado = 'CONFIRMADA' and new.estado = 'CONFIRMADA' then
    -- Lista blanca: una columna nueva queda cerrada mientras no se añada aquí.
    if (to_jsonb(new) - (array['requiere_revision', 'revision_motivo'] || v_columnas_generadas))
       is distinct from
       (to_jsonb(old) - (array['requiere_revision', 'revision_motivo'] || v_columnas_generadas)) then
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
  raise exception 'Transición o modificación de liquidación no permitida: % → %', old.estado, new.estado;
end;
$$;

revoke all on function public.liquidacion_instructora_proteger_cierre() from public, anon, authenticated, service_role;
