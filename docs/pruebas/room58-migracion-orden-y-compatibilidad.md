# ROOM 58 · Migración `20261218130000` — orden seguro y prueba de compatibilidad

Estado: **no aplicada en ningún entorno real**. Este documento no autoriza aplicarla. Verificado en CI con Supabase
desechable: orden de nombre (A, job RLS) y orden de producción (B, workflow `prueba-migracion-room58.yml`, ejecutada en
GitHub Actions el 18-dic-2026: 18/18 tests de `mensualidades-*` y esquema A = B sin diferencias), con todas las demás
aplicadas antes y la 130000 la última. No usa datos de producción.

## 1. Qué exige y qué toca

Prerrequisitos (cruzar **por nombre**, nunca por número, en `supabase_migrations.schema_migrations`):

| Migración (nombre) | Motivo |
|---|---|
| `cuota_sesiones_por_actividad` (20261217010000) | `reparto_sesiones`, CHECK de `controla_capacidad` |
| `saldo_cuota_reparto` (20261217020000) | saldo por periodo de cobro |
| `cupo_altas_tarifa` (20261217100000, #3132) | `tarifa_altas_plazas/ocupacion/reservar`; se parchean 3 anclas |
| `cuota_plaza_fija_respeta_limite_mensual` (20261216233000) | semántica de plaza fija |

Si falta cualquiera, los parches con ancla fallan **enteros** (transacción única, `lock_timeout 5s`): no queda estado a medias.

Contenido: aditivo. Columnas nuevas con NULL/default en `planes_tarifa` y `suscripciones`; tablas `capacidad_cuotas_config`,
`tarifa_espera`; funciones `baja_preaviso_*`, `capacidad_*`, `tarifa_espera_*`, `tarifa_disponibilidad`; triggers en
`suscripciones`, `planes_tarifa`, `tarifa_altas_plazas`; **reemplaza** `tarifa_altas_reservar` (wrapper con candado de estudio).
Apagado de serie: `baja_preaviso_dias` NULL, `controla_capacidad` false, cola sin fila, `CUOTA_ESPERA_AVISOS_REALES` sin definir.

## 2. Orden frente a las ya aplicadas

Confirmado en el historial de Supabase de producción (18-dic-2026, lectura por Marcos): `140000`–`170000`, `180000` (salud),
`190000` (huella/archivo) y `200000` (IBAN) **aplicadas**; la `130000` es la **única pendiente**. Por tanto se aplicaría
**la última**, después de seis posteriores por nombre: el orden de aplicación ≠ orden de nombre.

Dependencia funcional con 140000–200000: **ninguna** (escaneo estático, no ejecutado: solo comparten `studios`, `socios`,
`recibos`, `nivel_acceso_suficiente`, que aquí solo se referencian). Aun así, la compatibilidad se demuestra con la prueba B, no con el escaneo.

Procedimiento (solo con autorización explícita de Marcos):

1. Lectura (sin escribir) del ledger de producción: confirmar por nombre los 4 prerrequisitos y qué hay de 140000–200000.
2. Pasar antes la prueba B en base desechable (sección 3). Sin diff de esquema y tests verdes → continuar.
3. Aplicar **solo este fichero** por nombre (`apply_migration`). Nunca `supabase db push`, `migration repair` en lote ni renombrar una ya aplicada.
4. Según la convención del repo, alinear después el nombre del fichero con la versión que selle el ledger.
5. Sin activar nada: tarifas y estudios siguen igual hasta configurar `baja_preaviso_dias` / reparto + `controla_capacidad`.

Rollback: solo aditivo. Retirar triggers, funciones y tablas listadas y restaurar `tarifa_altas_reservar` a su versión de 100000.
Con datos ya escritos en `tarifa_espera` se pierde la cola. **No probado.**

## 3. Cómo probar la compatibilidad en base desechable

- **A (orden de nombre, ya en CI):** `supabase db reset` + `supabase/tests/**`. Verde en `bc9982271`.
- **B (orden de producción, ejecutada en CI; ver el workflow):** Postgres/Supabase local vacío. 1) Aplicar todas las migraciones **excepto** 130000. 2) Cargar datos ficticios con tarifas MENSUAL, suscripciones activas y plazas fijas (para validar los `validate constraint`). 3) Aplicar 130000 la última. 5) Comparar `pg_dump --schema-only` de A y B: el diff debe ser vacío salvo el orden. 6) Correr `supabase/tests/**` sobre B, en especial `mensualidades-*`.

## 4. Reserva libre ≠ plaza fija (no se dan por compatibles)

| Modelo | Cómo cuenta | Plaza fija |
|---|---|---|
| Cuota ordinaria (`limite_mensual`/`limite_semanal`, sin reparto) | **No** entra en la capacidad compartida | Sí la cubre (`cuota_cubre_plaza_fija`, `plaza_fija_respeta_limite_mensual`) |
| Cuota repartida (`reparto_sesiones`, `controla_capacidad`) | Saldo por periodo de cobro; reserva libre; entra en capacidad | **No compatible todavía** (comentario de #3125/#3128, no probado aquí) |

- La capacidad descuenta las plazas fijas de la oferta de cada sesión solo como **ocupación**; eso no hace compatible la cuota repartida con plaza fija.
- La prueba «Fuerza 4/8 como un solo bloque» demuestra únicamente **cupo compartido**. No conserva las reglas de reserva de una mensualidad ordinaria (tope por periodo de cobro en vez de mensual/semanal, y sin plaza fija). **No convertir tarifas reales.**
- Una socia con plaza fija no debe pasar a una cuota repartida sin decisión de producto (opciones: soportar plaza fija en cuota repartida, o bloquear el cambio en el panel).
- La cola de espera sigue **apagada** (`CUOTA_ESPERA_AVISOS_REALES`); no activarla.

## 5 · Publicar: autorización separada y comprobaciones previas

**Fusionar #3137 no aplica `130000`.** Para publicar hace falta una **autorización separada y explícita para aplicar `20261218130000` en producción, antes de desplegar el código** (el código nuevo llama a funciones y columnas que esa migración crea). Orden: (1) precomprobaciones, (2) autorización, (3) aplicar solo ese fichero, (4) instantánea posterior, (5) desplegar. Nada de esto se ha ejecutado en producción.

Preparado (solo lectura, `begin transaction read only` + `rollback`):

- `scripts/room58/precomprobaciones-solo-lectura.sql`: prerrequisitos por nombre; ROOM 58 no aplicada; si las columnas/tablas ya existen (con tipo y default); filas que incumplen cada uno de los **dos CHECK** (`planes_tarifa_baja_preaviso_dias_check`, `planes_tarifa_controla_capacidad_check`); ancla del parche de `tarifa_altas_reservar` (exactamente 1 coincidencia); transacciones largas que harían saltar `lock_timeout 5s`. Cualquier `REVISAR` = no aplicar.
- `scripts/room58/comprobacion-reservas-renovaciones.sql`: instantánea ANTES/DESPUÉS. Las líneas `INV|` (funciones de reserva y plazas fijas, triggers de `reservas`/`sesiones`) deben ser idénticas; los triggers previos de `suscripciones` siguen iguales (solo se añaden los nuevos); y las líneas `APAGADO|` (tarifas con preaviso/capacidad, bajas con fecha efectiva, cola) a 0.

Ambos scripts se ejecutan en CI sobre la base desechable (workflow `prueba-migracion-room58.yml`, antes y después de aplicar `130000`). Contra producción **solo** con permiso expreso y una conexión de solo lectura.

## 6. Comparación de definiciones: base desechable frente a producción (solo lectura)

Estado: la migración de #3137 figura en producción como `20261218222503` (aplicada el 18-dic-2026 con el contenido de
`20261218130000_mensualidades_espera_capacidad_preaviso.sql`). El nombre del fichero en el repo sigue siendo `130000`;
no se renombra: la convención del repo es cruzar las migraciones aplicadas **por nombre** (`mensualidades_espera_capacidad_preaviso`), no por número; otras ya aplicadas (p. ej. `iban_estudio_cifrado_y_auditoria_bancaria`, `20261218142552` en producción y `20261218200000` en el repo) también difieren de su fichero.

Qué se compara, sin datos de clientes (solo texto de definiciones y su md5):

| Qué | Script (solo catálogo) | Esperado, leído en producción | Lo compara |
|---|---|---|---|
| 25 funciones de ROOM 58 (incl. `tarifa_altas_reservar` y `_base`), 7 triggers, columnas, CHECK, índices, políticas RLS, RLS/ACL de las 2 tablas nuevas | `scripts/room58/huella-objetos.sql` | `scripts/room58/huella-produccion-esperada.txt` | paso «Huella de definiciones B…» de `prueba-migracion-room58.yml` |
| Funciones de reserva/plazas fijas y triggers de reservas, sesiones, suscripciones, planes y plazas de cuota | `scripts/room58/comprobacion-reservas-renovaciones.sql` (líneas `INV\|`/`TRG\|`) | `scripts/room58/inv-trg-produccion-esperado.txt` | paso «Reservas y renovaciones — B frente a…» |

La base desechable (B) se construye con el orden de producción y el fichero exacto de `main` aplicado el último. Cualquier
diferencia con lo leído en producción rompe el paso y deja `huella-diff.txt` / `inv-trg-diff.txt` en el artefacto
`prueba-b-esquemas`.

Límites, dichos sin rodeos:
- Las huellas de producción son de una lectura puntual; si alguien cambia esas funciones después, el esperado queda viejo.
- Lo que NO se puede comprobar solo con definiciones: que producción tuviera el mismo contenido de `reservar_plaza` etc.
  **antes** de aplicar. Solo se puede decir que **ahora** coincide (o no) con una base construida desde las migraciones.
- La instantánea «antes» de producción se tomó con una agregación de md5 que no quedó guardada como líneas; no es
  comparable con la de «después». Se mantienen los recuentos (6 funciones, 33 triggers de reservas/sesiones,
  20 triggers previos de suscripciones/planes/plazas): coinciden.

Si el paso falla por una diferencia, la consulta de solo lectura que tendría que autorizar Marcos para dar la causa:

```sql
-- Solo catálogo; sin datos de clientes. Sustituir <nombre> por la función que difiera.
select pg_get_functiondef(p.oid) from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname = '<nombre>';
```

Y, para ver si el historial de aplicación coincide con el fichero (solo nombres/versiones, sin contenido de datos):

```sql
select version, name from supabase_migrations.schema_migrations where name = 'mensualidades_espera_capacidad_preaviso';
```

### Resultado de la primera comparación (PR #3149, SHA `9fb8af2f8`)

- Objetos de ROOM 58 (73 huellas): **0 diferencias** entre la base desechable y producción.
- Triggers de reservas, sesiones, suscripciones, planes y plazas, y `reservar_plaza`, `cuota_cubre_plaza_fija`,
  `plan_cubre_tipo_clase`: idénticos.
- **Deriva encontrada, no de ROOM 58**: `fin_periodo_de_cuota`, `materializar_plazas_fijas` y
  `reservas_plaza_fija_sin_cuota` tienen en producción una definición distinta de la que construyen las migraciones del repo.
  `130000` no las toca (la prueba A/B de antes/después las da idénticas), así que no se puede atribuir a esta migración.
  Causa NO determinada: puede ser un cambio hecho fuera de migraciones, una migración aplicada con otro contenido o un
  efecto de orden. Por eso el workflow las compara aparte (`deriva-conocida.txt`) sin bloquear, y guarda la definición de B
  (`def-B-*.sql`).
- Para cerrarla hace falta que Marcos autorice leer `pg_get_functiondef` de esas tres funciones en producción (catálogo,
  sin datos de clientes) y compararlas con `def-B-*.sql`.

### Deriva de las 3 funciones: causa acotada (lectura autorizada por Marcos, solo catálogo)

Se leyó `pg_get_functiondef` de `fin_periodo_de_cuota`, `materializar_plazas_fijas` y `reservas_plaza_fija_sin_cuota` en
producción y se comparó con la base desechable (definiciones impresas en el log de la prueba B de `593bb0a8b`).
Resultado: **idénticas una vez quitados los comentarios `--` y los espacios**; producción no conserva los comentarios que sí
trae el fichero del repo (y `reservas_plaza_fija_sin_cuota` tiene un salto de línea distinto). Es decir, la deriva es de
texto, no de comportamiento.

No determinado: por qué producción perdió los comentarios (por ejemplo, aplicada con el SQL sin ellos). No afecta a ROOM 58.
El paso del workflow sigue comparando esas tres aparte, sin bloquear, porque la comparación exacta seguirá mostrando la
diferencia de texto.
