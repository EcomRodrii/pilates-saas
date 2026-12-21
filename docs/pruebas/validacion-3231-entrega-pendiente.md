# Validación de #3231 · cuota en pausa, renovación abonada y entrega pendiente

Estado a 21-dic-2026. Producción no se toca. La migración `20261221150000` no está autorizada en producción.

## 1. Lo que prueba el CI (base desechable, datos ficticios)

`supabase/tests/validacion-3231-pausa-entrega-pendiente.test.ts` corre en el job «RLS — base de datos real»
(Supabase local en el runner de GitHub, con todas las migraciones del repo, incluida `20261221150000`).

Escenario:
- cuota mensual de 69 € con cupo de 3 altas;
- pausa creada con la RPC real;
- recibo de renovación COBRADO con un PaymentIntent **inventado** (evidencia SIMULADO: no pasa por Stripe);
- la entrega queda pendiente;
- dos pasadas del conciliador, con una marca repetida entre ellas.

Cada comprobación imprime una línea `EVIDENCIA …` en el log del job:

| Comprobación | Esperado |
|---|---|
| Cobros | 1 recibo con el PI; ni recibos ni intentos de cobro nuevos (el conciliador no habla con Stripe: esto solo descarta cobros nuevos en la base) |
| Pasadas | la 1.ª entrega, la 2.ª no entrega nada (`yaDecididas`), ninguna fallida |
| Periodo | `fecha_fin` 31/01/2027 → 28/02/2027 (uno, no dos) |
| Créditos | una GANANCIA de 5 |
| Pausa | cuota PAUSADA, pausa ACTIVA, congelación abierta |
| Cupo | `tarifa_disponibilidad` idéntica antes y después |
| Reanudar a los 10 días | fin 10/03/2027, cuota ACTIVA |

Lo complementan `entregas-pendientes-renovacion.test.ts` (pasadas a la vez, respuesta perdida en mensual y bono,
pausa que empieza mientras se cobra, devolución a la vez), `renovacion-mensual-por-recibo-reversion.test.ts`
(ida → reversión → ida) y `panel-recibos-entrega-pendiente.test.ts` (el panel lee con RLS).

## 2. Ensayo con Stripe Sandbox en base aislada (21-dic-2026)

Preparado y ejecutado sin producción, sin el Preview de Vercel (apunta a producción) y sin contratar ninguna base:
- **Base:** Supabase local desechable en el Mac (Docker), con un `project_id` propio y puertos propios (`55321`/`55322`), en
  una copia de `supabase/` fuera del repo. Se le aplicaron todas las migraciones, la de #3231 la última, con los mismos
  ajustes de orden que usa el job RLS del CI. Además, en esa copia, `20261002133851_ledger_derechos.sql` va envuelta en
  `begin; … commit;` porque su `lock table` lo exige con la CLI local.
- **Stripe:** modo test de la cuenta de plataforma (clave `sk_test` de la CLI de Stripe; no se ha escrito en `.env.local`).
  Un PaymentIntent de 69 € con la tarjeta de prueba `pm_card_visa` y `livemode: false`: `pi_3UpBrtJyFtzyfjtm0mxYAMe8`,
  descripción «QA ficticio #3231 — renovación mensual en pausa (sin dinero real)». La cuenta Connect de prueba que se
  usaba antes ya no es accesible, así que el cargo no es directo sobre una cuenta conectada. El flujo probado (la entrega de
  la renovación por el conciliador) no llama a Stripe.
- **Escenario:** el mismo que el test del §1, con ese PaymentIntent en el recibo y un estudio y una clienta ficticios
  (`studio-rls-…`, correos `@rls-test.invalid`). Resultado: todas las líneas `EVIDENCIA` iguales a lo esperado, 1 test pasa,
  0 fallan. En Stripe, el PaymentIntent tiene un solo cargo de 6.900 céntimos, no reembolsado, después de las dos pasadas.

### Única tarea para Marcos (su sesión de Stripe)
Abrir el panel de Stripe de la cuenta TENTARE **en modo de prueba** → Pagos → buscar `pi_3UpBrtJyFtzyfjtm0mxYAMe8`, y
confirmar que hay **un solo pago de 69,00 €**, marcado como de prueba, con la descripción «QA ficticio #3231».

### Plazo de la renovación automática
El código programa el conciliador cada hora (`conciliar-cobros`, cron `0 * * * *`), pero no se ha verificado que esté
registrado y ejecutándose en producción. Por eso el panel no promete plazo: dice «en la próxima conciliación automática».

### Lo que no se ha probado
El panel en el navegador, un cargo directo sobre una cuenta conectada y el registro del cron en Inngest de producción.
