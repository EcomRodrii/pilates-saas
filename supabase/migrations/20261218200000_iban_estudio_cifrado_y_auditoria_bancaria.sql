-- ROOM 58 · (1) IBAN de la cuenta acreedora del estudio: solo se escribe cifrado; (2) auditoría de accesos a
-- información bancaria; (3) auditoría del recifrado masivo de claves. Migración nueva; NO modifica datos existentes:
-- las filas con el IBAN en claro se cifran con scripts/recifrar-ibans.ts (simulación por defecto, ejecución solo
-- autorizada). Hasta entonces el servidor sigue leyendo el valor antiguo en claro, sin cortar las remesas.

-- (1) Enmascarado para pantalla: los 4 últimos dígitos, escritos por el servidor junto al IBAN cifrado.
alter table public.studios add column if not exists sepa_iban_ultimos4 text check (sepa_iban_ultimos4 is null or sepa_iban_ultimos4 ~ '^[A-Z0-9]{4}$');

-- Un IBAN NUEVO o CAMBIADO solo entra cifrado (`enc:v1:`). No es un CHECK porque un CHECK (aunque sea NOT VALID) se
-- evalúa en cualquier UPDATE de la fila y rompería cualquier cambio de otra columna en un estudio con IBAN antiguo en
-- claro. Este trigger solo mira el UPDATE de la propia columna.
create or replace function public.studios_sepa_iban_solo_cifrado()
returns trigger language plpgsql security invoker set search_path = '' as $f$
begin
  if tg_op = 'INSERT' and not public.es_llamada_servicio() then
    new.sepa_iban_ultimos4 := null; -- un usuario no escribe el enmascarado (lo escribe el servidor)
  end if;
  if tg_op = 'UPDATE' and new.sepa_iban is not distinct from old.sepa_iban then
    return new;
  end if;
  if new.sepa_iban is not null and new.sepa_iban not like 'enc:v1:%'
     and coalesce(current_setting('tentare.recifrado_iban', true), '') <> 'on' then
    raise exception 'studios.sepa_iban: el IBAN solo se guarda cifrado (enc:v1:)' using errcode = 'check_violation';
  end if;
  if new.sepa_iban is null then
    new.sepa_iban_ultimos4 := null;
  end if;
  return new;
end;
$f$;
revoke all on function public.studios_sepa_iban_solo_cifrado() from public, anon, authenticated;
drop trigger if exists studios_sepa_iban_solo_cifrado on public.studios;
create trigger studios_sepa_iban_solo_cifrado before insert or update of sepa_iban on public.studios
  for each row execute function public.studios_sepa_iban_solo_cifrado();

-- (2) Accesos a información bancaria. Sin datos bancarios: ni IBAN, ni cifrado, ni titular; solo quién, dónde, qué, cuándo y para qué.
create table if not exists public.banco_accesos_auditoria (
  id bigint generated always as identity primary key,
  studio_id text not null,                       -- sin FK: el rastro sobrevive al estudio
  user_id text,                                  -- usuario de la sesión (null = proceso de servidor)
  rol text,
  operacion text not null check (operacion in ('LECTURA', 'CONSULTA', 'DESCIFRADO', 'DESCARGA', 'EXPORTACION', 'ESCRITURA', 'RECIFRADO')),
  objeto text not null check (objeto in ('MANDATO_SEPA', 'CUENTA_ACREEDORA')),
  objeto_id text,                                -- id del mandato, o del estudio para la cuenta acreedora
  cantidad integer check (cantidad is null or cantidad >= 0),
  finalidad text not null check (btrim(finalidad) <> ''),
  origen text,                                   -- ruta o proceso que lo hizo
  registrada_en timestamptz not null default now()
);
create index if not exists idx_banco_accesos_estudio on public.banco_accesos_auditoria (studio_id, registrada_en desc);

-- (3) Cada fila tocada por un recifrado (o simulada), con los ids NO secretos de las claves.
create table if not exists public.iban_recifrado_auditoria (
  id bigint generated always as identity primary key,
  ejecucion_id text not null,
  modo text not null check (modo in ('SIMULACION', 'EJECUCION')),
  tabla text not null check (tabla in ('mandatos_sepa', 'studios')),
  registro_id text not null,
  studio_id text not null,
  resultado text not null check (resultado in ('RECIFRADO', 'CIFRADO_LEGADO', 'AL_DIA', 'ERROR', 'CONFLICTO')),
  clave_origen text,
  clave_destino text,
  detalle text,
  registrada_en timestamptz not null default now()
);
create index if not exists idx_iban_recifrado_ejecucion on public.iban_recifrado_auditoria (ejecucion_id);

alter table public.banco_accesos_auditoria enable row level security;
alter table public.iban_recifrado_auditoria enable row level security;
revoke all on table public.banco_accesos_auditoria, public.iban_recifrado_auditoria from public, anon, authenticated;
grant all on table public.banco_accesos_auditoria, public.iban_recifrado_auditoria to service_role;
create policy exige_doble_factor on public.banco_accesos_auditoria as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.iban_recifrado_auditoria as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

create or replace function public.auditoria_bancaria_inmutable()
returns trigger language plpgsql set search_path = '' as $f$
begin
  raise exception 'auditoría bancaria: el registro es inmutable' using errcode = 'insufficient_privilege';
end;
$f$;
revoke all on function public.auditoria_bancaria_inmutable() from public, anon, authenticated;
create trigger banco_accesos_inmutable before update or delete on public.banco_accesos_auditoria
  for each row execute function public.auditoria_bancaria_inmutable();
create trigger iban_recifrado_inmutable before update or delete on public.iban_recifrado_auditoria
  for each row execute function public.auditoria_bancaria_inmutable();

-- (4) RECIFRADO sin perder la evidencia del mandato. `mandatos_sepa_ligar_evidencia` cuenta cualquier cambio del valor
-- de `iban` como cambio de DATOS del mandato: sube `datos_version`, deja obsoleta la evidencia del mandato firmado y
-- anota DATOS_CAMBIADOS. Recifrar el MISMO IBAN con otra clave cambia el valor guardado pero no el dato: no debe
-- invalidar nada. Solo `iban_cambiar_cifrado` (service_role) levanta la marca, y solo para cambiar el cifrado.
create or replace function public.mandatos_sepa_ligar_evidencia()
returns trigger
language plpgsql
set search_path = ''
as $f$
declare
  v_datos_cambiados boolean;
  v_evidencia_nueva boolean;
  v_solo_recifrado boolean := coalesce(current_setting('tentare.recifrado_iban', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    new.datos_version := 1;
    new.evidencia_datos_version := case when new.evidencia_tipo is not null then 1 end;
    return new;
  end if;

  if new.evidencia_tipo is null and old.evidencia_tipo is not null then
    new.evidencia_tipo := old.evidencia_tipo;
    new.evidencia_referencia := old.evidencia_referencia;
    new.registrado_por := old.registrado_por;
    new.registrado_en := old.registrado_en;
  end if;

  v_datos_cambiados := new.ref_mandato is distinct from old.ref_mandato
                    or new.fecha_firma is distinct from old.fecha_firma
                    or (new.iban is distinct from old.iban and not v_solo_recifrado);
  v_evidencia_nueva := new.evidencia_tipo is not null
                   and (new.evidencia_tipo, new.evidencia_referencia, new.registrado_en)
                       is distinct from (old.evidencia_tipo, old.evidencia_referencia, old.registrado_en);

  new.datos_version := old.datos_version + case when v_datos_cambiados then 1 else 0 end;
  new.evidencia_datos_version := case when v_evidencia_nueva then new.datos_version else old.evidencia_datos_version end;
  return new;
end;
$f$;
revoke all on function public.mandatos_sepa_ligar_evidencia() from public, anon, authenticated;

-- Compare-and-set: cambia el valor cifrado SOLO si sigue siendo `p_esperado`. Devuelve 'OK' o 'CONFLICTO'.
create or replace function public.iban_cambiar_cifrado(p_tabla text, p_id text, p_esperado text, p_nuevo text, p_ultimos4 text default null)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $f$
declare v_n bigint;
begin
  if p_tabla not in ('mandatos_sepa', 'studios') then raise exception 'iban_cambiar_cifrado: tabla % no admitida', p_tabla; end if;
  perform set_config('tentare.recifrado_iban', 'on', true);
  if p_tabla = 'mandatos_sepa' then
    update public.mandatos_sepa set iban = p_nuevo where id = p_id and iban = p_esperado;
  else
    update public.studios set sepa_iban = p_nuevo, sepa_iban_ultimos4 = coalesce(p_ultimos4, sepa_iban_ultimos4)
      where id = p_id and sepa_iban = p_esperado;
  end if;
  get diagnostics v_n = row_count;
  perform set_config('tentare.recifrado_iban', 'off', true);
  return case when v_n = 1 then 'OK' else 'CONFLICTO' end;
end;
$f$;
revoke all on function public.iban_cambiar_cifrado(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.iban_cambiar_cifrado(text, text, text, text, text) to service_role;
