-- Clases que se suman al nivel sin ser asistencias (19-dic, pedido del fundador para probar niveles
-- altos en su propia cuenta sin inventar clases ni reservas en un estudio). Solo se cambia desde la
-- base de datos: ninguna ruta lo escribe y la alumna no puede tocarlo (la tabla es solo de servidor).
alter table public.perfil_global
  add column if not exists clases_extra integer not null default 0
  constraint perfil_global_clases_extra_rango check (clases_extra between 0 and 5000);
