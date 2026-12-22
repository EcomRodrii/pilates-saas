# Membresías: matriz comercial y preguntas de producto abiertas

21-dic-2026. Base: `main` en `3cf148b8`. El contrato motor ↔ panel es **uno solo**: `docs/membresias/contrato-motor-panel.md`
(PR #3231). Este documento no define ninguna interfaz: dice qué casos comerciales se pueden vender hoy y qué falta decidir.

Leyenda: **[V]** comprobado en el código o en un test, con su ruta.

## 1. Matriz comercial frente al motor actual

| Caso | Cómo se configura hoy | Estado | Evidencia o hueco |
|---|---|---|---|
| 69 € 2+2 (Mix 4) | Cuota `MENSUAL` con `repartoSesiones` | Soportado | CI: `lib/cuotas/room58-aceptacion.test.ts`, `supabase/tests/rls-cuota-reparto-sesiones.test.ts` [V]. Sandbox de Stripe (informe ROOM 58): 31,16 € el 18/01, 2+2 sin arrastre y 69 € el 01/02, **en un ensayo con reloj de la app y eventos lanzados a mano**. No prueba el programador real |
| 100 € 8 combinables | `BONO` de 8 con varios `tiposClaseIds` | Soportado | `PlanTarifa.tiposClaseIds`; sublímite por actividad con `limitePorTipo` (`lib/types.ts`) [V] |
| 80 € fija semanal en meses de 5 semanas | Cuota `MENSUAL` con `limiteMensual` y `plazaFijaRespetaLimiteMensual` | Soportado (lo decide el estudio) | `supabase/tests/rls-cuota-plaza-fija-tope-mensual.test.ts` [V]. Una cuota repartida no cubre clase fija |
| 150 € ilimitada con tope diario | Cuota `MENSUAL` sin tope | **Sin motor** | Solo existen `limiteSemanal`, `limiteMensual` y `limitePorTipo` [V] |
| 60 € 4 sesiones en 45 días | `BONO` de 4 con `validezDias: 45` | Soportado | `PlanTarifa.validezDias` [V] |
| Bono familiar: 10 sesiones para 2 personas | — | **Sin motor** | Un bono tiene una sola titular (`suscripciones.socio_id`) [V] |
| Cuota + 2 privadas | Cuota + `BONO` de 2 limitado al tipo de clase privada | Soportado si la privada es una **clase** con su tipo | Las **citas** (`lib/citas`) no gastan bonos [V]. El complemento convive con la cuota y no la sustituye sin una acción explícita (E2E `e2e/membresias-contratadas.spec.ts`, casos ⚠️) [V] |
| Franja horaria por tarifa | — | **Sin motor** | Ningún campo de `PlanTarifa` limita el horario [V] |

## 2. Saldo vigente frente a historial registrado (detalle del panel)

El saldo que vale es `suscripciones.sesiones_restantes`. El libro `movimientos_derecho` llegó después, y la auditoría del motor
(contrato, fila A9) cuenta bonos vivos con saldo y ningún movimiento. Por eso el detalle:

- enseña el **saldo vigente** y el **historial registrado** por separado;
- no reconstruye el saldo a partir del libro;
- no presenta «sin movimientos» como cero.

La clasificación está en `estadoHistorial` (`lib/membresias/detalle.ts`), con tests en `lib/membresias/detalle.test.ts` y en el E2E.

## 3. Preguntas de producto sin respuesta

Son decisiones de Marcos o de cada estudio. Ninguna se resuelve en código hasta tener respuesta.

1. **Tope diario de la ilimitada.** ¿Cuenta por día natural del estudio o por franja? ¿Una cancelación a tiempo libera el hueco del día?
2. **Bono familiar.** ¿Hay una titular que paga y beneficiarias? ¿Cada persona tiene un tope propio dentro de las 10? ¿Quién ve el saldo y quién recibe los avisos? ¿Qué pasa si una de ellas se da de baja?
3. **Franja por tarifa.** ¿Se limita por hora de inicio, por día de la semana o por los dos? ¿Afecta a las plazas fijas ya asignadas?
4. **Privadas.** ¿Las privadas son clases (aforo 1) o citas? Si son citas, ¿deben gastar de un bono? Hoy no lo hacen.
5. **Cambiar el catálogo con contratos vivos** (contrato, fila A12). ¿Un cambio de precio o de reparto afecta solo a las ventas nuevas por defecto? ¿Aplicarlo a lo ya vendido es una acción explícita, con vista previa y por separado para precio y condiciones?
6. **Pausa.** ¿Alarga la vigencia o no? ¿Se cancelan las reservas incompatibles o solo se avisan? ¿Distinguimos fijas de puntuales?
7. **Recuperaciones** (contrato, fila A11). ¿Hay un tope por periodo configurable por tarifa? ¿Una recuperación puede generar otra? ¿Se pueden usar al mes siguiente solo con la cuota activa?
8. **Recuperar en una tarifa superior.** ¿Se cobra la diferencia antes de confirmar?
9. **Impago con reservas futuras.** ¿Se mantienen, se bloquean o se cancelan? ¿Lo decide cada estudio?
10. **Ampliar la caducidad.** ¿Son dos mecanismos (gracia sin condición y días extra solo con cuota vigente) o uno?
11. **Saldo de un bono histórico sin movimientos.** ¿Se concilia con una apertura (contrato, PR 5 del plan) o se deja tal cual, con el aviso del panel?
