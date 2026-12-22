# Decisión pendiente · ¿una renovación cobrada reactiva una cuota cancelada o caducada?

Estado a 21-dic-2026: **sin decidir; no se cambia nada.** #3231 conserva el comportamiento de
`main`. Decide Marcos.

## Qué pasa hoy (`main` y #3231, sin diferencias)

- Cobrar un recibo de **renovación** de una cuota `CANCELADA` o `EXPIRADA` la vuelve a poner
  `ACTIVA` y suma el periodo:
  - mensual: antes un `UPDATE` directo en `lib/billing/renovacion-server.ts`; ahora la RPC
    `extender_cuota_por_recibo`;
  - bono: `renovar_bono_idempotente`, sin cambios.
- No reactiva la deuda que quedó al cancelar: un recibo con `tras_cancelar_cuota` se cobra sin
  entregar nada (migración `20260915215311`).
- El filtro está **antes**, al crear el recibo. La socia solo puede renovar desde el portal una cuota
  cancelada si el estudio lo permite con `studios.renovar_sola_cuota_cancelada` (por defecto sí;
  `lib/billing/renovar-plan-reglas.ts`). La entrega no vuelve a preguntar.

## Qué cambia con #3231 (riesgo, no regla)

Con la RPC, la reactivación dispara en la misma transacción los triggers de `suscripciones.estado`:
candado de la socia, cupo de altas de la tarifa y política de recibos al cancelar. Si alguno la
rechaza (p. ej. la tarifa ya no tiene cupo), la entrega queda **pendiente**: el conciliador la
reintenta y avisa a Sentry a las 24 h. Antes, un rechazo así se guardaba como `fallo` decidido.

## Opciones

| Opción | Efecto | Coste |
|---|---|---|
| A. Mantener (hoy) | Pagar la renovación reactiva; la política del estudio filtra antes | Ninguno. Si el cupo está lleno, la entrega queda atascada y hay que mirarla a mano |
| B. Reactivar solo si la política lo permite **al entregar** | La entrega vuelve a mirar `renovar_sola_cuota_cancelada` | Un cobro ya hecho sin entrega: hay que devolverlo, y es un flujo nuevo |
| C. Nunca reactivar al entregar; dar un alta nueva | Separa el contrato viejo del nuevo | Cambia el ancla y el historial; hay que reescribir la renovación desde el portal |

Recomendación del motor: **A**, añadiendo en un PR aparte un aviso al panel cuando una
reactivación quede pendiente por cupo. B y C mueven dinero y necesitan decisión de producto.

Relacionado: §7 de `contrato-motor-panel.md` (despliegue de #3231) y A4 en su matriz (un bono
pausado que se reactiva al cobrar, aún sin corregir).
