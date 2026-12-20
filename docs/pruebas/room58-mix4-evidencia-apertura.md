# ROOM 58 · Mix 4 · evidencia reutilizable para la apertura (solo pruebas ficticias ya existentes)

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

Ningún test lo recorre: todos los de preaviso crean la suscripción el día 1 (`'2027-01-01'`→`'2027-01-31'`) y los de Mix 4 con
periodo parcial no existen. Por la lectura del código (`baja_preaviso_evaluar`, migración `mensualidades_espera_capacidad_preaviso`)
hay una discrepancia probable, **no ejecutada**:

- En plazo (hasta el 25/01/2027) el campo `ultimo_cobro` sale de `inicio_periodo_de_cuota(fecha_fin)` = `date_trunc('month', 31/01)` = **01/01/2027**.
- El último cobro real de esa alta fue el del **18/01/2027 (31,16 €)**, no un cobro del 01/01 (la cuota no existía).
- El texto de la alumna diría «El último cobro es el del 1 de enero, ya hecho», que es falso para esa alta.
- Fuera de plazo (26/01) no hay problema: `ultimo_cobro` = 01/02 (el cobro de 69 € que ya no se evita), la baja es efectiva el 28/02.

Qué probar (con fixtures ficticios, en el job RLS, sin Stripe ni cobros), en un solo escenario:
1. Cuota Mix 4 con cobro día 1; suscripción `fecha_inicio` 2027-01-18, `fecha_fin` 2027-01-31.
2. Reservar las 4 sesiones del periodo (2 Reformer + 2 Yoga/Fuerza) y comprobar que la 5.ª se rechaza.
3. `baja_preaviso_evaluar` el 2027-01-25: esperado `en_plazo` true, `fecha_efectiva` 2027-01-31, `ultimo_cobro` **2027-01-18**.
4. `baja_preaviso_evaluar` el 2027-01-26: `en_plazo` false, `fecha_efectiva` 2027-02-28, `ultimo_cobro` 2027-02-01.
5. Renovación a 28/02 sin arrastre: 2+2 de nuevo (no 3 de Reformer).

Si el paso 3 devuelve 2027-01-01, hace falta una migración nueva (no se toca la ya aplicada) que use
`greatest(inicio_periodo_de_cuota(fecha_fin), fecha_inicio)` cuando el primer periodo es parcial. Cambiarla es decisión aparte:
toca producción y exige autorización explícita.

## 3 · Lo que sigue sin probarse
- Cobros reales en Stripe (modo test): preparado en `room58-mix4-stripe-test.md`, no ejecutado.
- El caso de la sección 2: ni probado ni descartado.
