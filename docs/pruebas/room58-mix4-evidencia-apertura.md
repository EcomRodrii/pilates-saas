# ROOM 58 · Mix 4 · evidencia reutilizable para la apertura (solo pruebas ficticias ya existentes)

> **Sustituido por `room58-matriz-cierre-operativo.md`** (20-dic-2026): esa es la matriz vigente; este texto queda como detalle.

Alcance: mapa de lo que YA prueban los tests del repo (datos ficticios, sin Stripe, sin cobros, sin tarifas publicadas) y
el caso exacto que falta. No reabre el cupo de #3137 ni cambia código. Nada de esto se ha ejecutado en local: los tests
corren en la CI de GitHub (job «Tests unitarios» y job «RLS — base de datos real», verdes en `09832a5ec`, #3149).

## 1 · Qué está cubierto y dónde

| Requisito | Prueba existente | Qué demuestra | Qué NO demuestra |
|---|---|---|---|
| Alta 18/01/2027 de 69 € = **31,16 €**, hasta el 31/01; renovación el 01/02 por **69 €** | `lib/cuotas/room58-aceptacion.test.ts:10` (unitaria, sin BD) | importe, `fechaFin` y primer cobro del cálculo (`prorrateoDeAlta`) | que Stripe cobre esos importes (eso es `docs/pruebas/room58-mix4-stripe-test.md`, preparada y no ejecutada) |
| Mix 4 libre: **2 Reformer + 2 a elegir Yoga/Fuerza**; la 3.ª de Reformer se rechaza aunque sobren las de suelo | `supabase/tests/rls-cuota-reparto-sesiones.test.ts:135` y `:145` | reparto por grupo y reserva libre | periodo parcial 18–31/01 (usa 18/01→18/02 de 2028) |
| Sin arrastre: el periodo siguiente tiene 2, no 3 | `rls-cuota-reparto-sesiones.test.ts:278` | tras sobrar un crédito, la renovación da 2 | la renovación del 01/02 tras un primer periodo corto |
| Periodos de mes entero alineados al día 1, también tras febrero | `rls-cuota-reparto-sesiones.test.ts:290` | meses enteros desde `fecha_fin` de fin de mes | que el primer periodo prorrateado (18–31/01) dé 2+2 completos |
| Capacidad compartida Mix 4 / Fusión 4 / Fuerza 4/8, dos ventas a la vez | `supabase/tests/mensualidades-espera-capacidad-preaviso.test.ts:153` y `mensualidades-capacidad-sintetica.test.ts` | el cupo compartido | (no es el motivo de esta revisión) |
| Baja con **7 días**: el día 25/01 entra, el 26/01 no; último cobro | `mensualidades-espera-capacidad-preaviso.test.ts:56` | límite exacto de 7 días, `ultimo_cobro` = 01/01 en plazo y 01/02 fuera, sobre una cuota que empieza el **día 1** | una cuota que empieza **a mitad de mes** (ver 2) |
| Baja: fuera de plazo renueva UNA vez; reintento no mueve la fecha | `mensualidades-espera-capacidad-preaviso.test.ts:80` y `:253` | idempotencia y una sola renovación | idem |
| Textos de la baja («el último cobro es el del …») | `lib/cuotas/baja-preaviso-textos.test.ts:8` | solo formatea lo que recibe | que el dato recibido sea correcto |

## 2 · El caso exacto que falta

> **Actualización 20-dic-2026:** corregido en `20261220110000_baja_preaviso_ultimo_cobro_por_recibo.sql` y probado en
> `mensualidades-espera-capacidad-preaviso.test.ts`. Lo que sigue describe el fallo original. La migración **no está
> aplicada en producción**.

**Baja con 7 días de preaviso sobre el alta prorrateada del 18/01/2027 (Mix 4, 31,16 €, `fecha_fin` 31/01).**

**Resultado: el fallo existía y está corregido en el repo (no en producción).**

- Confirmado en el job RLS de CI (commit `b408e4a91`): en plazo (25/01/2027) `ultimo_cobro` devolvía `2027-01-01` en lugar de `2027-01-18`.
- Corrección: migración nueva `20261220110000_baja_preaviso_ultimo_cobro_por_recibo.sql` (la 130000 no se toca). En plazo, `ultimo_cobro` = último recibo
  `COBRADO` de la suscripción con `fecha_cobro` en `[inicio del periodo − 7, fecha_fin]` (se excluyen `rec-penaliz-`, `rec-suelta-`, `rec-pos-`, `rec-cita-`);
  sin recibo, `greatest(inicio_periodo_de_cuota(fecha_fin), fecha_inicio)`. Fuera de plazo no cambia (siguiente cobro).
- Demostración con datos ficticios (`supabase/tests/mensualidades-espera-capacidad-preaviso.test.ts`, job RLS verde en `986b51626`):
  - apertura: alta 18/01, recibo `rec-prorrateo-` 31,16 € cobrado el 18/01 → en plazo 18/01 (efectiva 31/01); fuera de plazo 01/02 (efectiva 28/02);
  - sin recibo: 18/01 por el fallback `fecha_inicio`;
  - mensualidad normal 01/01–31/01, 69 € → 01/01 en plazo, 01/02 fuera; un cobro tardío del 03/01 manda sobre el día 1;
  - una penalización cobrada o un recibo PENDIENTE no cuentan.
- **La migración NO está aplicada en producción**: hasta que Marcos la autorice, producción sigue devolviendo 01/01 en ese caso.

## 3 · Lo que sigue sin probarse
- Cobros reales en Stripe (modo test): preparado en `room58-mix4-stripe-test.md`, no ejecutado.
- El caso de la sección 2: ni probado ni descartado.
