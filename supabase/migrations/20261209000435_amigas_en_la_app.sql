-- Amigas dentro del estudio (app de la alumna).
--
-- La relación ya existe (`socio_companeras`, 20260826203011). Esto añade lo que
-- decide cada una y cada estudio, y la última conexión. Aditiva: nada cambia
-- de valor ni se borra.
--
-- Las tres columnas de `socios` son SOLO del servidor: `authenticated` no tiene
-- grant de tabla sobre `socios`, así que sin grant por columna el equipo del
-- estudio no puede leer ni escribir cuándo abre la app cada alumna.

-- El estudio puede apagarlo (por ejemplo, con alumnas menores).
alter table public.studios
  add column if not exists amigas_activas boolean not null default true;

-- Apagado de serie: tus amigas solo ven a qué clases vas si lo enciendes.
alter table public.socios
  add column if not exists amigas_ven_mis_clases boolean not null default false;

-- «En línea / última vez», y el botón para ocultarlo.
alter table public.socios
  add column if not exists app_vista_en timestamptz;
alter table public.socios
  add column if not exists app_conexion_oculta boolean not null default false;
