-- PASO 1 de 2. Los bonos combinados (un pago único que reparte sus sesiones por actividad) se pueden CREAR en todos los estudios: en los que
-- ya existen y, de serie, en los nuevos. La VENTA SIGUE CERRADA: no se compran, no se asignan y no salen en la app ni en la Caja.
-- Abrirla es el paso 2, aparte y con su propio sí: supabase/verificacion/bonos-combinados/abrir-venta-en-todos.sql
--
-- Solo cambia interruptores del estudio. No toca tarifas, compras, recibos ni reservas. Deja anotado qué pasa si un día se cierra la venta:
-- las tarifas se ocultan, y un pago ya abierto que se cobre se entrega.
--
-- VAN APARTE, y ni siquiera se escribe en su fila:
--   · el estudio con cualquiera de los cuatro interruptores ya tocado a mano: si lo tiene apagado o cerrado, es a propósito. Los cuatro con su
--     valor de fábrica es «nunca se ha tocado»: si alguno está así a propósito, hay que decirlo antes, porque aquí no se distingue;
--   · el que ya tenga creada alguna tarifa combinada, publicada o no.
-- Se quedan con `bonos_combinados_en_todos` a false, que es lo que mira el paso 2 y la vuelta atrás para no tocarlos tampoco.
--
-- ORDEN: antes, el código que llega con ella, ya desplegado. El formulario anterior publica el bono aunque la venta esté cerrada, y el
-- estudio que no vende otra cosa pasaría a exigir un plan que nadie puede comprar. El código no lee la columna nueva: puede ir primero.
-- Va entera en una transacción (así la aplica Supabase): si algo no cuadra, no queda nada.
-- ANTES y DESPUÉS: supabase/verificacion/bonos-combinados/estado-encendido.sql (solo lectura, solo números).
-- DESHACER:        supabase/verificacion/bonos-combinados/revertir-encendido.sql
set lock_timeout = '5s';

-- Los que ya existen empiezan aparte; más abajo entran los que toca.
alter table public.studios add column if not exists bonos_combinados_en_todos boolean not null default false;
comment on column public.studios.bonos_combinados_en_todos is
  'Sigue los cambios que se hacen en todos los estudios a la vez. A false, va aparte: solo se toca a mano, salvo al cerrar la venta en todos.';
grant select (bonos_combinados_en_todos) on public.studios to authenticated;

-- Los nuevos nacen así, también los que crea el navegador: no puede mandar estas columnas, así que toma el valor de serie.
alter table public.studios
  alter column bonos_combinados_en_todos set default true,
  alter column bonos_combinados_activo set default true,
  alter column bonos_combinados_tarifa_cerrada set default 'OCULTAS',
  alter column bonos_combinados_cobro_abierto set default 'RESPETAR';
comment on column public.studios.bonos_combinados_activo is 'Puede crear bonos que reparten sesiones por actividad. Encendido de serie; solo lo cambia el servidor. Apagarlo cierra la venta y no toca lo ya comprado.';

-- O cambian solo estos interruptores, o no cambia nada: escribir en `studios` despierta sus disparadores, y uno de ellos pone la
-- fecha de fin de contrato, de la que cuelga el borrado de datos. La línea 10 de estado-encendido.sql dice antes si la pondría.
do $encender$
declare
  c_suyas constant text[] := array['bonos_combinados_en_todos', 'bonos_combinados_activo', 'bonos_combinados_tarifa_cerrada', 'bonos_combinados_cobro_abierto', 'bonos_combinados_venta_abierta'];
  v_antes text;
  v_despues text;
begin
  select md5(string_agg((to_jsonb(s) - c_suyas)::text, '|' order by s.id)) into v_antes from public.studios as s;
  update public.studios as s
     set bonos_combinados_en_todos = true, bonos_combinados_activo = true, bonos_combinados_tarifa_cerrada = 'OCULTAS', bonos_combinados_cobro_abierto = 'RESPETAR'
   where not s.bonos_combinados_en_todos and not s.bonos_combinados_activo and not s.bonos_combinados_venta_abierta
     and s.bonos_combinados_tarifa_cerrada is null and s.bonos_combinados_cobro_abierto is null
     and not exists (select 1 from public.planes_tarifa as p
                      where p.studio_id = s.id and p.tipo = 'BONO' and p.reparto_sesiones is not null);
  select md5(string_agg((to_jsonb(s) - c_suyas)::text, '|' order by s.id)) into v_despues from public.studios as s;
  if v_despues is distinct from v_antes then
    raise exception 'NO SE HA CAMBIADO NADA: encender cambiaba algo más que los interruptores de algún estudio.';
  end if;
end
$encender$;
