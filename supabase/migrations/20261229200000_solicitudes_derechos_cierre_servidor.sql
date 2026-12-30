-- Las solicitudes de derechos se cierran solo por el servidor (`/api/socios/solicitudes-derechos`, service_role), que
-- anota quién y cuándo. Se retira el UPDATE directo desde el navegador. Sin cambios de datos, plazos ni estados.
drop policy if exists solicitudes_derechos_resolver on public.solicitudes_derechos;
revoke update (estado, resuelta_en, resuelta_por, nota) on table public.solicitudes_derechos from authenticated;
