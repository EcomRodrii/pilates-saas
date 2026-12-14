-- Un reto se completa una vez por alumna. Dos evaluaciones a la vez podían
-- escribir dos filas en el historial (el crédito ya era único en reward_actions).
-- Se conserva la primera de cada pareja.
--
-- ⚠️ Como con los logros (20260914175000): `restaurar_backup` repone esta tabla
-- sin ON CONFLICT. Una copia anterior con un par repetido fallaría con 23505 al
-- restaurarse; se quita el duplicado de la copia antes de restaurar.
delete from public.challenge_history a
  using public.challenge_history b
  where a.studio_id = b.studio_id and a.socio_id = b.socio_id and a.challenge_id = b.challenge_id
    and (a.creado_en, a.id) > (b.creado_en, b.id);

create unique index if not exists challenge_history_socio_reto_unico
  on public.challenge_history (studio_id, socio_id, challenge_id);
