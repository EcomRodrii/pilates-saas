# Reconciliación segura del historial de Supabase

## Evidencia comprobada el 29-11-2026

Proyecto `dwqvdycjcffqwfkzapvi`, estado `ACTIVE_HEALTHY`. Se aplicaron y
verificaron **solo** dos migraciones nuevas, forward-only, mediante ejecución
explícita de sus SQL; no se usó `db push` ni se alteraron datos históricos:

- `20261129100000_liquidaciones_inmutables_confirmadas.sql`
- `20261129103000_reconciliar_preferencia_email_valoracion.sql`

Después se registraron exactamente esas dos versiones como aplicadas. La
consulta posterior del ledger confirmó que ambas están alineadas entre local y
remoto, junto con `20261128083955_p0_historial_y_salvaguardas`.

La inspección de producción confirmó además:

- El trigger de liquidaciones incluye INSERT/UPDATE/DELETE y protege campos
  económicos y de auditoría; el rol `service_role` conserva sus grants de
  UPDATE/DELETE, sometidos al trigger.
- `studios.pedir_valoracion_por_email` existe, es `NOT NULL DEFAULT true` y
  `authenticated` tiene el grant de columna de UPDATE esperado.

## Deriva histórica pendiente

El ledger local/remoto sigue mostrando **cinco versiones solo locales**
(`20261103100000`, `20261104100000`, `20261121100000`, `20261128140000`,
`20261128140100`) y **tres solo remotas** (`20261016102306`,
`20261121113442`, `20261123122236`). Algunas ya se habían considerado
divergencias de nombre/efecto; eso no prueba que todo el SQL histórico sea
equivalente ni que sea seguro marcarlo en bloque.

No se ha hecho una reconciliación masiva del ledger. La aplicación continúa
requiriendo mapear cada versión a su SQL, comparar el esquema real y los efectos
concretos, y separar cambios ya presentes de cambios ausentes. Una decisión de
`migration repair` se debe justificar por versión y evidencia, con snapshot,
revisión y verificación posterior. Si el efecto falta, preparar una migración
forward-only pequeña y revisada; no volver a aplicar una migración histórica
indiscriminadamente.

## Siguiente plan seguro

1. Guardar el ledger remoto y los hashes de las migraciones locales como
   artefacto de revisión.
2. Para cada una de las ocho divergencias pendientes, inspeccionar el SQL y
   consultar objetos, grants, policies, triggers y datos relevantes en remoto;
   documentar `presente`, `ausente` o `parcial` con consultas reproducibles.
3. Reproducir los casos en una copia/staging antes de cualquier mutación.
4. Proponer para revisión, por versión, una migración correctiva nueva o una
   reparación puntual del ledger si se prueba equivalencia completa.
5. Aplicar solo el plan aprobado y volver a consultar el ledger y los efectos.

No se debe ejecutar `supabase db push` para resolver esta divergencia ni usar
`migration repair` histórico en lote. La deriva queda **pendiente**, aunque las
dos migraciones nuevas del bloque sí están aplicadas y verificadas.
