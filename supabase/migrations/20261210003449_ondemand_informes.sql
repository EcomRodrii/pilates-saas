-- Informes On Demand: cuánto se ha visto cada vídeo, por día.
--
-- `segundos` solo dice por dónde va la alumna. Esto apunta lo visto de verdad, {"2026-12-10": 340}, y empieza a
-- contar desde hoy: no hay histórico anterior. Va dentro de `ondemand_progreso` para que la exportación y la
-- supresión de sus datos (RGPD) la cubran sin tocar nada. Sigue sin leerla nadie desde el navegador: el informe lo
-- calcula el servidor para propietaria y gerencia.
alter table public.ondemand_progreso
  add column if not exists vistas_por_dia jsonb not null default '{}'::jsonb;

-- Mismo fallo que `ondemand_activo`: «abrir la entrada N minutos antes» no se podía guardar sin este GRANT.
grant update (directo_minutos_antes) on public.studios to authenticated;
