-- Clases online: el interruptor «Mostrar On Demand en la app» no se podía guardar.
--
-- ⚠️ `authenticated` solo escribe las columnas de `studios` que se nombran (migr 20260910171150) y la
-- migración de Clases online (20261209101156) añadió `ondemand_activo` sin su GRANT: el panel recibía
-- «permission denied» al activarlo. La política de UPDATE de `studios` sigue mandando sobre quién puede.
grant update (ondemand_activo) on public.studios to authenticated;
