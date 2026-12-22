-- Reactivar una ficha que conserva su cuenta activa su acceso igual que cambiarle el rol: el trigger
-- `instructores_rol_dinero_exige_permiso` (20260930085216) pasa a vigilar también `activo`. La función no
-- cambia y no se toca ninguna fila.
drop trigger if exists trg_instructores_rol_dinero_exige_permiso on public.instructores;
create trigger trg_instructores_rol_dinero_exige_permiso
  before update of rol, activo on public.instructores
  for each row
  when (old.rol is distinct from new.rol or (old.activo is false and new.activo is not false))
  execute function public.instructores_rol_dinero_exige_permiso();
