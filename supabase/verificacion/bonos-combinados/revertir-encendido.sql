-- ESCRIBE. Deshace los dos pasos: 20261231020000_bonos_combinados_editor_en_todos y, si se había aplicado, abrir-venta-en-todos.sql.
--   psql -1 -v ON_ERROR_STOP=1 -f revertir-encendido.sql
-- Para dejar de vender NO hace falta: basta con cerrar-venta-en-todos.sql. Esto quita además la opción de crearlos en Productos.
-- Lo ya comprado sigue valiendo, y lo que ya se estaba pagando se entrega. Las tarifas creadas se quedan como están, pero no se venden.
-- ⚠️ Las tarifas ya publicadas siguen publicadas: el estudio que no venda otra cosa seguirá exigiendo un plan que nadie puede comprar.
-- Para que sus clientas puedan reservar sin él, quitarle ahí «Disponible para vender» en Productos.
-- No toca los que van aparte. Sale cuántos se han apagado. Se puede repetir.
-- La columna `bonos_combinados_en_todos` se queda, a false. Volver a aplicar el paso 1 no enciende al que ya creó un bono combinado.
set lock_timeout = '5s';
alter table public.studios
  alter column bonos_combinados_en_todos set default false,
  alter column bonos_combinados_venta_abierta set default false,
  alter column bonos_combinados_activo set default false,
  alter column bonos_combinados_tarifa_cerrada drop default,
  alter column bonos_combinados_cobro_abierto drop default;
comment on column public.studios.bonos_combinados_activo is 'Puede crear bonos que reparten sesiones por actividad. Apagado de serie; solo lo cambia el servidor. Apagarlo no toca lo ya comprado.';
comment on column public.studios.bonos_combinados_venta_abierta is 'Se pueden vender bonos combinados. Cerrarla no toca tarifas ni compras.';
with c as (
  update public.studios as s
     set bonos_combinados_en_todos = false, bonos_combinados_activo = false, bonos_combinados_venta_abierta = false,
         bonos_combinados_tarifa_cerrada = null, bonos_combinados_cobro_abierto = null
   where s.bonos_combinados_en_todos
  returning 1)
select count(*) as apagados from c;
