# Reconciliación segura del historial de Supabase

## Evidencia comprobada el 29-11-2026

Las consultas al proyecto remoto fueron de solo lectura. No se ejecutó `db push`,
`migration repair`, ni se aplicó DDL remoto.

- `20261128083955_p0_historial_y_salvaguardas` aparece en
  `supabase_migrations.schema_migrations`.
- `20261128140000_plaza_fija_aforo_por_clienta` no aparece con ese nombre, pero
  el efecto sí está: `dar_plaza_fija_con_cupo` cuenta socias distintas y
  `EXECUTE` solo está concedido a `service_role`. El comprobador reconoce esta
  divergencia concreta; no se altera el historial remoto.
- `20261128140100_studios_pedir_valoracion_por_email` no aparece y faltaba
  `studios.pedir_valoracion_por_email`. Es una deriva funcional real, no solo
  un alias de nombre.

## Reconciliación propuesta

La migración histórica queda intacta. Esta rama añade
`20261129103000_reconciliar_preferencia_email_valoracion.sql`, una migración
forward-only e idempotente que añade únicamente la columna aditiva, su comentario
y el permiso de actualización por columna que ya esperaba el producto. No toca
filas, saldos, políticas RLS ni datos históricos. El comprobador seguirá
marcando la deriva hasta que la base remota registre esta migración nueva; solo
entonces tratará el nombre histórico como reconciliado.

Antes de aplicarla en cualquier entorno compartido, el procedimiento es:

1. Revisar el SQL y comprobar en staging la migración más los permisos del rol
   `authenticated`.
2. Confirmar que el despliegue de aplicación no se adelanta a la columna.
3. Aplicar **solo** `20261129103000_reconciliar_preferencia_email_valoracion`
   mediante el procedimiento de release aprobado. No ejecutar `db push` ni
   marcar migraciones históricas como aplicadas.
4. Consultar de nuevo la columna, su `NOT NULL DEFAULT true`, el grant por
   columna y el nombre forward-only en `schema_migrations`; correr el
   comprobador de deriva.

La migración original ausente debe seguir documentada como nombre histórico no
registrado. La evidencia del forward migration es la que permite al
comprobador cerrar esa divergencia, no una reparación artificial del catálogo.

## Límites de evidencia

La migración forward-only se prueba en la base efímera local y el checker tiene
un caso de regresión para los estados antes y después de aplicarla. Producción
permanece sin cambios hasta una operación de release explícita.
