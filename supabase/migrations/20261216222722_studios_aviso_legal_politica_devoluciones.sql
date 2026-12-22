-- Dos textos del módulo Políticas: el aviso legal y la política de devoluciones que escribe el estudio
-- y lee la alumna en su app. Informativos: NO forman parte del texto que se sella al aceptar
-- (privacidad + términos), así que cambiarlos no afecta al cobro de penalizaciones.
-- null o vacío = no lo ha escrito. `studios` se escribe por lista blanca de columnas.
alter table public.studios
  add column if not exists aviso_legal text,
  add column if not exists politica_devoluciones text;

grant update (aviso_legal, politica_devoluciones) on public.studios to authenticated;
