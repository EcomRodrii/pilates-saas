-- TENTARE — reglas mínimas de clases y salas en la base de datos (20-dic-2026).
--
-- Los formularios ya las piden, pero la base de datos no: hay caminos que crean o cambian clases y salas sin
-- pasar por ellos (app de gestión, portal de instructora, importaciones, pestañas con una versión vieja). Hoy
-- se podía guardar una clase de 0 plazas (`sesiones_aforo_no_negativo`, 0035, solo prohíbe negativas), una
-- que termina a la vez o antes de empezar, o una sala con capacidad 0, que propone 0 plazas a cada clase nueva.
--
--  · sesiones_fin_despues_de_inicio: una clase termina después de empezar.
--  · sesiones_aforo_minimo_uno:      una clase tiene al menos 1 plaza.
--  · salas_capacidad_minima_uno:     en una sala cabe al menos 1 persona.
--
-- NOT VALID, como los CHECK de 0035: valen para TODA escritura nueva (insert y update) y no revisan las filas
-- que ya existen, así que el despliegue no depende de lo que haya en producción. Una fila antigua que no
-- cumpla sigue leyéndose igual; lo que no se puede es volver a guardarla mal.
--
-- Una clase CANCELADA queda fuera de las dos reglas de `sesiones`: cancelar una clase antigua con datos malos
-- tiene que funcionar siempre (es justo lo que la arregla), y una cancelada no se reserva ni ocupa sala.
--
-- Validarlas del todo (`validate constraint`) es un paso aparte, tras revisar los datos. Para contarlos:
--   select count(*) from public.sesiones where not cancelada and (fin <= inicio or aforo_maximo < 1);
--   select count(*) from public.salas where capacidad < 1;
--
-- ADITIVA: solo restricciones nuevas; no toca datos, columnas, políticas ni funciones.

set lock_timeout = '5s';

alter table public.sesiones drop constraint if exists sesiones_fin_despues_de_inicio;
alter table public.sesiones
  add constraint sesiones_fin_despues_de_inicio
  check (cancelada is true or fin > inicio) not valid;

alter table public.sesiones drop constraint if exists sesiones_aforo_minimo_uno;
alter table public.sesiones
  add constraint sesiones_aforo_minimo_uno
  check (cancelada is true or aforo_maximo >= 1) not valid;

alter table public.salas drop constraint if exists salas_capacidad_minima_uno;
alter table public.salas
  add constraint salas_capacidad_minima_uno
  check (capacidad >= 1) not valid;
