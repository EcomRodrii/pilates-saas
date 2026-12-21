# Membresías: contrato motor ↔ panel

21-dic-2026. Base: `main` en `3cf148b8`. **Estado: propuesta del panel (#3204), pendiente de que la acepte el motor (#3198).**
Las dos sesiones no tienen canal directo; hasta que el motor lo confirme, nada de aquí cambia el comportamiento del motor.

Leyenda: **[V]** comprobado en el código o en un test, con su ruta; **[P]** propuesta, sin implementar.

## 1. Quién hace qué

| Responsabilidad | Dónde vive | Dueño |
|---|---|---|
| Alta, importe y periodo pagado | `asignar_plan_completo` (migr `20261220203152`), `lib/billing/alta-bajas.ts`, `lib/billing/prorrateo.ts` [V] | Motor |
| Cambio de cuota (ahora con diferencia o al renovar) | `cambiar_cuota_con_diferencia`, `cambiar_cuota_al_renovar`, `lib/billing/cambio-cuota.ts` [V] | Motor |
| Baja con preaviso | RPC `baja_preaviso_evaluar` / `_programar` / `_revocar`; `app/api/suscripciones/baja-preaviso` (`previsualizar` = simulación) [V] | Motor |
| Pausa | `congelar_suscripcion` / `descongelar_suscripcion` (migr `20261207180516`) [V] | Motor |
| Reactivar | `reactivar_suscripcion` con consulta previa del importe (migr `20261220203152`) [V] | Motor |
| Qué derecho gasta una reserva | `evaluar_reserva`, `reservar_plaza` → `reservas.bono_suscripcion_id`; `consumir_bono_interno`, `liberar_derecho` [V] | Motor |
| Libro de saldo (ledger) | tabla `movimientos_derecho` (migr `20261002133851`, RLS `puede_ver_finanzas`), lectura `leerMovimientosBono` (`lib/student/mis-bonos-servidor.ts`) [V] | Motor escribe, panel lee |
| Venta en Caja | `registrar_venta_pos` con `p_solo_calcular` [V] | Motor |
| Cobros, Stripe y webhooks | `app/api/stripe/**`, `app/api/public/checkout-embebido`, `app/api/public/renovar-plan`, `app/api/pos/venta` [V] | Motor |
| Catálogo, Contratadas, detalle, editor y textos | `components/membresias/**`, `lib/membresias/**` [V] | Panel |
| Lectura del detalle para el equipo | `app/api/membresias/movimientos` (este PR) [V] | Panel |

Regla: **el panel nunca calcula dinero ni decide qué derecho gasta una reserva.** Enseña lo que devuelve el motor. Lo que el panel calcula (estado de la fila, «gasta de esta membresía») sale de columnas que ya escribe el motor (`reservas.bono_suscripcion_id`, `suscripciones.*`).

## 2. Simulación previa: lo que falta

Hoy solo simulan la baja (`previsualizar`) y la reactivación (consulta previa) [V]. El alta, el cambio de cuota y la pausa se ejecutan sin una vista previa del servidor.

Propuesta [P]. Un único punto, `POST /api/membresias/simular`, reutilizado desde el detalle, la ficha, Caja y el checkout. **No escribe nada.**

```ts
type Accion = 'alta' | 'cambio' | 'pausa' | 'baja' | 'reactivar';
interface PeticionSimular {
  accion: Accion;
  suscripcionId?: string;   // cambio, pausa, baja y reactivar
  socioId?: string;         // alta
  planId?: string;          // alta y cambio
  desde?: string;           // YYYY-MM-DD, pausa y baja
  hasta?: string;           // YYYY-MM-DD, pausa
  cuando?: 'ahora' | 'al-renovar'; // cambio
}
interface Simulacion {
  importeAhora: number;            // € que se cobran al confirmar (0 si nada)
  ultimoCargo: { fecha: string; importe: number } | null;
  proximoCargo: { fecha: string; importe: number } | null;
  ultimoAcceso: string | null;     // último día con derecho a reservar
  saldo: { antes: number | null; despues: number | null };
  ancla: string | null;            // día de cobro tras la acción
  reservas: { compatibles: string[]; incompatibles: { id: string; motivo: string }[] };
  bloqueos: { codigo: string; motivo: string; solucion: string }[]; // vacío = se puede confirmar
  firma: string;                   // se devuelve al confirmar; si el servidor ya no calcula lo mismo → 409
}
```

La `firma` sigue el patrón que #3198 ya usa en el alta (409 `ALTA_CAMBIADA` si el importe no coincide) [V: `lib/billing/cortesia-servidor.ts:277`]. Así el panel nunca confirma un importe distinto del que enseñó.

Para el motor, implementarla es envolver en modo sin escritura lo que ya existe: `baja_preaviso_evaluar`, la consulta de `reactivar_suscripcion`, `registrar_venta_pos(p_solo_calcular)` y, para pausa y cambio, una función de evaluación nueva. **Requiere migración: la decide y la aplica #3198, no este PR.**

## 3. Estados que el panel enseña

- Contrato: `EstadoContratada` en `lib/membresias/contratadas.ts` (`PAGO_PENDIENTE`, `AGOTADA`, `VENCIDA`, `BAJA_PROGRAMADA`, `ACTIVA`, `PAUSADA`, `CANCELADA`, `CADUCADA`) [V].
- Recibo: `SituacionRecibo` en `lib/billing/situacion-recibo.ts` [V].
- Cobertura de una reserva: `esta` / `otro-bono` / `sin-gasto`, a partir de `reservas.bono_suscripcion_id` (`lib/membresias/detalle.ts`) [V].
- Motivos de bloqueo: hoy los devuelve cada RPC con su propio texto. [P] Unificar en `{codigo, motivo, solucion}` dentro de `Simulacion.bloqueos`.

## 4. Matriz comercial frente al motor actual

Qué se puede vender hoy sin código nuevo. Escenarios de ROOM 58 ya probados: `docs/pruebas/room58-matriz-cierre-operativo.md` y `docs/pruebas/room58-mix4-stripe-test.md`.

| Caso | Cómo se configura hoy | Estado | Evidencia o hueco |
|---|---|---|---|
| 69 € 2+2 (Mix 4) | Cuota `MENSUAL` con `repartoSesiones` | Soportado | ROOM 58 fila 2: CI `lib/cuotas/room58-aceptacion.test.ts`, `supabase/tests/rls-cuota-reparto-sesiones.test.ts`; Stripe test **antes** de #3198, no repetido después |
| 100 € 8 combinables | `BONO` de 8 con varios `tiposClaseIds` | Soportado | `PlanTarifa.tiposClaseIds` (`lib/types.ts`); sublímite por actividad con `limitePorTipo` |
| 80 € fija semanal en meses de 5 semanas | Cuota `MENSUAL` con `limiteMensual` y `plazaFijaRespetaLimiteMensual` | Soportado (lo decide el estudio) | ROOM 58 fila 7: `supabase/tests/rls-cuota-plaza-fija-tope-mensual.test.ts` (con el ajuste solo reserva las 4 primeras). Una cuota repartida no cubre clase fija (fila 7) |
| 150 € ilimitada con tope diario | Cuota `MENSUAL` sin tope | **Hueco: no hay tope diario** | Solo existen `limiteSemanal`, `limiteMensual` y `limitePorTipo`. Hace falta un campo y su regla en `evaluar_reserva`: motor |
| 60 € 4 sesiones en 45 días | `BONO` de 4 con `validezDias: 45` | Soportado | `PlanTarifa.validezDias` |
| Bono familiar: 10 sesiones para 2 personas | — | **Hueco: un bono es de una sola socia** | `suscripciones.socio_id` es único. Necesita titulares adicionales y un tope por persona: modelo de datos, decisión de producto |
| Cuota + 2 privadas | Cuota + `BONO` de 2 limitado al tipo de clase privada | Soportado si la privada es una **clase** con su tipo | Las **citas** (`lib/citas`) no gastan bono: no hay referencia a bonos ahí. El complemento convive con la cuota y no la sustituye sin acción explícita (E2E `membresias-contratadas.spec.ts`, casos ⚠️) |

## 5. Siguiente paso por lado

- **Motor (#3198):** aceptar o corregir la sección 2; decidir el tope diario y el bono compartido (son decisiones de producto: se escalan a Marcos).
- **Panel (#3204):** con la simulación disponible, el simulador previo a pausar, cambiar y dar de baja en el detalle, reutilizado desde la ficha y Caja. Mientras tanto, solo el detalle de lectura de este PR.
