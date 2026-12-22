-- Importador de reservas (Migración Mágica): cada lote decide el aforo y escribe EN UNA TRANSACCIÓN, bajo el mismo
-- cerrojo de clase que `reservar_plaza` y `mover_clase_gestion`.
--
-- Antes el importador leía aforo y ocupación de todo el estudio al empezar, calculaba qué clases necesitaban ampliarse
-- (con el OK de quien importa), subía el aforo con un UPDATE sin comprobar y hacía después `insert` directos en
-- `reservas`. Entre la lectura y el insert pasaban segundos o minutos: si alguien movía una clase a una sala menor o
-- le bajaba el aforo, el insert seguía con datos viejos y dejaba la clase por encima de su aforo SIN que nadie lo
-- hubiera confirmado. Con `mover_clase_gestion` el cerrojo hace que el insert espere al traslado, pero esperar no
-- revalida nada: este lote sí.
--
-- Qué hace: bloquea las clases del lote (`for update`, en orden de id: sin interbloqueo entre dos importaciones ni con
-- un traslado), cuenta lo que ocupa plaza HOY, y si el lote la rebasa:
--   · la clase estaba entre las que quien importa confirmó ampliar (`p_ampliaciones`: por clase, el aforo que vio —`desde`— y
--     el que se confirmó —`a`—) y sigue igual (su aforo no ha BAJADO desde que se vio) y lo necesario no pasa de lo
--     confirmado → se amplía a lo necesario;
--   · si no (clase nueva en apuros, aforo bajado por un traslado, más reservas de las confirmadas) → `AFORO_CAMBIO:<id>` y
--     no se escribe NADA de este lote. El importador pide confirmar de nuevo.
-- Clases FUTURAS: el límite es `aforo_efectivo` (aforo menos máquinas averiadas, como al reservar), no el nominal, y lo que
-- se amplía suma esas averías. Clases PASADAS (historial): el nominal, como siempre. Una clase futura CANCELADA no admite
-- reservas activas, y cada cliente tiene que ser del estudio (la ruta ya lo resuelve; aquí se repite por si alguien llama a la RPC).
-- El importador siempre escribe `spot_id` nulo (las plazas del mapa no se importan), así que no puede arrastrar una
-- plaza de la sala anterior; aquí se fija a null igual, para que no dependa del cliente.
--
-- Solo la llama el servidor (service_role). No toca datos al crearse. Revertir:
--   drop function public.importar_reservas_lote(text, jsonb, jsonb);
create or replace function public.importar_reservas_lote(
  p_studio_id text,
  p_filas jsonb,
  p_ampliaciones jsonb default '{}'::jsonb
)
returns table(insertadas integer, aforo_ampliado integer)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_ses record;
  v_conf jsonb;
  v_ocupan integer;
  v_limite integer;
  v_averias integer;
  v_socios integer;
  v_pedidos integer;
  v_nuevas integer;
  v_pedidas integer;
  v_encontradas integer := 0;
  v_ampliado integer := 0;
  v_insertadas integer;
begin
  perform public.validar_studio_mismatch(p_studio_id);
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'FILAS_INVALIDAS';
  end if;

  -- Cada fila trae id, clase, cliente y estado: un nulo se rechaza aquí (`reservas.socio_id` admite nulos y se colaría).
  if exists (
    select 1 from jsonb_array_elements(p_filas) as f
     where coalesce(f ->> 'id', '') = '' or coalesce(f ->> 'sesion_id', '') = ''
        or coalesce(f ->> 'socio_id', '') = '' or coalesce(f ->> 'estado', '') = ''
  ) then
    raise exception 'FILAS_INVALIDAS';
  end if;

  select count(distinct f ->> 'sesion_id') into v_pedidas from jsonb_array_elements(p_filas) as f;

  select count(distinct f ->> 'socio_id') into v_pedidos from jsonb_array_elements(p_filas) as f;
  select count(*) into v_socios
    from public.socios as so
   where so.studio_id = p_studio_id and so.borrado_en is null
     and so.id in (select distinct f ->> 'socio_id' from jsonb_array_elements(p_filas) as f);
  if v_socios < v_pedidos then raise exception 'SOCIO_NO_ENCONTRADO'; end if;

  for v_ses in
    select s.id, s.aforo_maximo, s.cancelada, s.inicio, s.fin, s.sala_id
      from public.sesiones as s
     where s.studio_id = p_studio_id
       and s.id in (select distinct f ->> 'sesion_id' from jsonb_array_elements(p_filas) as f)
     order by s.id
       for update
  loop
    v_encontradas := v_encontradas + 1;
    select count(*) into v_ocupan
      from public.reservas as r
     where r.studio_id = p_studio_id and r.sesion_id = v_ses.id and r.estado in ('CONFIRMADA', 'ASISTIDA');
    select count(*) into v_nuevas
      from jsonb_array_elements(p_filas) as f
     where f ->> 'sesion_id' = v_ses.id and f ->> 'estado' in ('CONFIRMADA', 'ASISTIDA');

    if coalesce(v_ses.cancelada, false) and v_ses.inicio > now() and exists (
      select 1 from jsonb_array_elements(p_filas) as f
       where f ->> 'sesion_id' = v_ses.id and f ->> 'estado' in ('CONFIRMADA', 'LISTA_ESPERA', 'ASISTIDA', 'PENDIENTE_APROBACION')
    ) then
      raise exception 'SESION_CANCELADA:%', v_ses.id;
    end if;

    -- Futura: plazas utilizables (menos averías); pasada: aforo nominal. Averías = lo que resta a lo nominal.
    if v_ses.inicio > now() then
      v_limite := public.aforo_efectivo(v_ses.id);
      -- Se CUENTAN las averías (no se restan del efectivo, que `aforo_efectivo` recorta a 0 si superan el aforo).
      select count(*)::integer into v_averias
        from public.bloqueos_maquina as b
       where b.sala_id = v_ses.sala_id
         and tstzrange(b.desde, coalesce(b.hasta, 'infinity')) && tstzrange(v_ses.inicio, v_ses.fin);
    else
      v_limite := v_ses.aforo_maximo;
      v_averias := 0;
    end if;

    -- Aforo 0 o nulo = sin tope (igual que el aviso del importador).
    -- Solo si el lote añade plazas ocupadas: un lote de bajas, faltas o espera no amplía nada.
    if v_nuevas > 0 and coalesce(v_ses.aforo_maximo, 0) > 0 and v_ocupan + v_nuevas > v_limite then
      v_conf := coalesce(p_ampliaciones, '{}'::jsonb) -> v_ses.id;
      if v_conf is not null
         and v_ses.aforo_maximo >= coalesce((v_conf ->> 'desde')::integer, 2147483647)
         and v_ocupan + v_nuevas + v_averias <= coalesce((v_conf ->> 'a')::integer, 0) then
        update public.sesiones as s set aforo_maximo = v_ocupan + v_nuevas + v_averias
         where s.id = v_ses.id and s.studio_id = p_studio_id;
        v_ampliado := v_ampliado + 1;
      else
        raise exception 'AFORO_CAMBIO:%', v_ses.id;
      end if;
    end if;
  end loop;

  if v_encontradas < v_pedidas then raise exception 'SESION_NO_ENCONTRADA'; end if;

  insert into public.reservas (id, studio_id, sesion_id, socio_id, estado, spot_id, posicion_espera, check_in_en, creado_en, bono_consumo_rastreado)
  select f ->> 'id', p_studio_id, f ->> 'sesion_id', f ->> 'socio_id', f ->> 'estado', null, null,
         nullif(f ->> 'check_in_en', '')::timestamptz, coalesce(nullif(f ->> 'creado_en', '')::timestamptz, now()), false
    from jsonb_array_elements(p_filas) as f;
  get diagnostics v_insertadas = row_count;

  return query select v_insertadas, v_ampliado;
end;
$function$;

revoke all on function public.importar_reservas_lote(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.importar_reservas_lote(text, jsonb, jsonb) to service_role;
