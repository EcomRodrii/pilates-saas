-- ═══════════════════════════════════════════════════════════════════════════
-- Valoraciones: UNA por combinación (estudio, cliente, tipo de clase, profesional).
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Antes se pedía valorar CADA clase (una valoración por cliente y sesión) y saturaba.
-- Ahora cada cliente valora una vez cada combinación tipo de clase + profesional dentro
-- del mismo estudio: Reformer con María, Reformer con Juana y Mat con Juana son tres
-- peticiones; el siguiente Mat con Juana ya no se pide.
--
-- Esta tabla es la FUENTE ÚNICA de las peticiones, para sus dos canales (la app, con su
-- aviso del móvil, y el correo de Resend). El UNIQUE de abajo es la cerradura: la primera
-- petición de una combinación la reclama con un INSERT … ON CONFLICT DO NOTHING; quien
-- pierde la carrera (el correo o la app, a la vez) no pide nada. No se puede duplicar
-- aunque dos procesos corran a la vez.
--
-- Estados: PENDIENTE (pedida, sin contestar), VALORADA (hay valoración), DESCARTADA (la
-- clienta dijo «ahora no»: no se vuelve a pedir esa combinación).
--
-- Supresión (RGPD): CONSERVAR. Solo guarda ids, estado y fechas (ni nota ni comentario: eso vive en `valoraciones`,
-- que ya anonimiza `anonimizar_socio`), así que no cambia esa función. Al borrar el estudio o la persona, cae en cascada.
--
-- Las valoraciones históricas NO se tocan (`valoraciones` queda igual: 37 combinaciones
-- ya tienen más de una, por eso el UNIQUE vive aquí y no sobre `valoraciones`). Se
-- respetan sembrando una fila VALORADA por combinación ya valorada, con su valoración
-- más antigua.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.valoraciones_solicitudes (
  id            text primary key,
  studio_id     text not null references public.studios(id) on delete cascade,
  socio_id      text not null references public.socios(id) on delete cascade,
  tipo_clase_id text not null references public.tipos_clase(id) on delete cascade,
  instructor_id text not null references public.instructores(id) on delete cascade,
  -- La clase que la originó (la que se enseña en la tarjeta y el correo).
  sesion_id     text references public.sesiones(id) on delete set null,
  estado        text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'VALORADA', 'DESCARTADA')),
  valoracion_id text references public.valoraciones(id) on delete set null,
  creada_en     timestamptz not null default now(),
  resuelta_en   timestamptz,
  -- Quién la distribuye (el GANADOR, decidido al crearla): APP = la tarjeta de la app (la creó la clienta al abrir
  -- la app) o CORREO = la creó el barrido de Resend (el correo, y también la tarjeta/aviso de esa misma clase).
  -- Solo `CORREO` puede enviar correo, y una sola vez (`correo_enviado_en`).
  canal         text not null default 'APP' check (canal in ('APP', 'CORREO')),
  correo_enviado_en timestamptz,
  constraint valoraciones_solicitudes_una_por_combinacion unique (studio_id, socio_id, tipo_clase_id, instructor_id)
);

create index if not exists idx_valoraciones_solicitudes_socio
  on public.valoraciones_solicitudes (studio_id, socio_id, estado);
create index if not exists idx_valoraciones_solicitudes_sesion
  on public.valoraciones_solicitudes (sesion_id) where sesion_id is not null;

-- Solo el servidor (service role) la lee y la escribe: las clientas no tocan sus propias
-- peticiones desde el navegador, pasan por las rutas que comprueban sesión y asistencia.
alter table public.valoraciones_solicitudes enable row level security;
revoke all on table public.valoraciones_solicitudes from public, anon, authenticated;
grant select, insert, update, delete on table public.valoraciones_solicitudes to service_role;
create policy exige_doble_factor on public.valoraciones_solicitudes as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

comment on table public.valoraciones_solicitudes is
  'Una petición de valoración por (estudio, cliente, tipo de clase, profesional). Fuente única de la app y del correo; el UNIQUE evita pedir dos veces la misma combinación aunque dos procesos lo intenten a la vez.';

-- ── Histórico: cada combinación ya valorada queda como VALORADA ─────────────────────────
-- Idempotente (ON CONFLICT DO NOTHING). Se usa la valoración MÁS ANTIGUA de la combinación.
insert into public.valoraciones_solicitudes (id, studio_id, socio_id, tipo_clase_id, instructor_id, sesion_id, estado, valoracion_id, creada_en, resuelta_en)
select distinct on (v.studio_id, v.socio_id, s.tipo_clase_id, v.instructor_id)
  'vsol-' || md5(v.studio_id || '|' || v.socio_id || '|' || s.tipo_clase_id || '|' || v.instructor_id),
  v.studio_id, v.socio_id, s.tipo_clase_id, v.instructor_id, v.sesion_id, 'VALORADA', v.id,
  coalesce(v.creado_en, now()), coalesce(v.creado_en, now())
from public.valoraciones v
join public.sesiones s on s.id = v.sesion_id
where s.tipo_clase_id is not null
order by v.studio_id, v.socio_id, s.tipo_clase_id, v.instructor_id, v.creado_en asc nulls last
on conflict do nothing;

-- ── Escritura ATÓMICA: decisión + valoración + registro de la combinación en UNA transacción ──────────
-- Antes la app insertaba la valoración y DESPUÉS marcaba la combinación (dos escrituras: si la segunda fallaba
-- quedaba una valoración sin registrar y otra posterior podía duplicarla). Aquí todo va junto y bajo el candado
-- de la fila de la combinación (FOR UPDATE): dos valoraciones a la vez de la misma combinación se serializan y la
-- segunda recibe `combinacion_ya_valorada`. Nada se borra: el histórico no se toca.
create or replace function public.registrar_valoracion(
  p_id text, p_studio_id text, p_socio_id text, p_sesion_id text, p_tipo_clase_id text, p_instructor_id text,
  p_puntuacion integer, p_comentario text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sol_id text := 'vsol-' || md5(p_studio_id || '|' || p_socio_id || '|' || p_tipo_clase_id || '|' || p_instructor_id);
  v_sol public.valoraciones_solicitudes%rowtype;
begin
  -- 1) La combinación existe (si no la pidió nadie, se crea ya) y se bloquea hasta el final de la transacción.
  insert into public.valoraciones_solicitudes (id, studio_id, socio_id, tipo_clase_id, instructor_id, sesion_id, estado, canal)
  values (v_sol_id, p_studio_id, p_socio_id, p_tipo_clase_id, p_instructor_id, p_sesion_id, 'PENDIENTE', 'APP')
  on conflict (studio_id, socio_id, tipo_clase_id, instructor_id) do nothing;
  select * into v_sol from public.valoraciones_solicitudes
   where studio_id = p_studio_id and socio_id = p_socio_id and tipo_clase_id = p_tipo_clase_id and instructor_id = p_instructor_id
   for update;

  -- 2) Ya valoró ESTA clase (histórico incluido): no es una valoración nueva; quien llama decide si la actualiza.
  if exists (select 1 from public.valoraciones where socio_id = p_socio_id and sesion_id = p_sesion_id) then
    return jsonb_build_object('resultado', 'misma_sesion_ya_valorada');
  end if;

  -- 3) Otra clase de la misma combinación ya valorada: no se guarda.
  if v_sol.estado = 'VALORADA' then
    return jsonb_build_object('resultado', 'combinacion_ya_valorada');
  end if;

  -- 4) Valoración y registro, juntos: si algo falla, la transacción entera vuelve atrás.
  insert into public.valoraciones (id, studio_id, instructor_id, sesion_id, socio_id, puntuacion, comentario)
  values (p_id, p_studio_id, p_instructor_id, p_sesion_id, p_socio_id, p_puntuacion, p_comentario);
  update public.valoraciones_solicitudes
     set estado = 'VALORADA', valoracion_id = p_id, sesion_id = p_sesion_id, resuelta_en = now()
   where id = v_sol.id;
  return jsonb_build_object('resultado', 'creada');
end;
$$;
revoke all on function public.registrar_valoracion(text, text, text, text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.registrar_valoracion(text, text, text, text, text, text, integer, text) to service_role;
