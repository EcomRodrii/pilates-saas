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

## 2. Lo que el CI no prueba: cobro real en Stripe Sandbox

No hay preview aislada con una URL:
- La comprobación «Supabase Preview» se salta: la rama no tiene rama de Supabase, y crearla es de pago. No se ha creado.
- El despliegue de Vercel de la rama usa la base de producción. No sirve para esta prueba, y aplicar ahí la migración está prohibido.
- El entorno de ROOM 58 (#3132) era local en el Mac: Supabase en Docker, `next dev` y una clave `sk_test`. Hoy Docker no
  arranca y este worktree no tiene clave de test. No se han copiado claves de otro worktree.

Para que Marcos lo pruebe en su Mac, con datos ficticios:
1. Arrancar Docker (Colima o Docker Desktop) y, en esta rama, `supabase start` y `supabase db reset`. Se aplican todas
   las migraciones en el orden del repo: primero la migración y después el código.
2. Poner en `.env.local` su `sk_test_…` y el `whsec_…` de `stripe listen`, y comprobarlo con `node scripts/stripe-sandbox-check.mjs`.
3. Arrancar `npm run dev`, `stripe listen --forward-connect-to localhost:3000/api/stripe/webhook` y `npx inngest-cli@latest dev`.
4. Crear un estudio ficticio con una cuenta conectada de prueba, una tarifa mensual de 69 € con cupo, una clienta ficticia con
   la tarjeta `4242 4242 4242 4242` guardada y una regla de 5 créditos por renovación.
5. Generar el recibo de renovación (cron de renovaciones) **antes** de pausar, y después pausar a la clienta desde el panel.
   No está comprobado que el cron genere recibos de cuotas ya pausadas. Cobrar el recibo off-session.
6. Para forzar el pendiente, revocar la ejecución de `extender_cuota_por_recibo` a `service_role` solo en esa base local,
   cobrar, y volver a conceder la ejecución.
7. Lanzar dos veces el conciliador (`conciliar-cobros-dispatcher` desde la interfaz de Inngest).
8. Comprobar con el SQL de las líneas `EVIDENCIA` del test, y en el panel de Stripe test, que hay un solo PaymentIntent.

Coste: 0 €. Stripe test, Supabase local e Inngest dev son gratuitos. La alternativa remota sería una rama de Supabase.
No tiene cuota fija: se cobra el cómputo a 0,01344 USD por hora con el tamaño Micro (unos 0,32 USD al día), más la salida
de datos. Los créditos de cómputo no lo cubren, ni lo para el límite de gasto (documentación de Supabase, «Manage Branching
usage», consultada el 21-dic-2026). Para usar esa rama con la app, además, habría que cambiar las variables de Vercel de la
rama. No se ha contratado nada ni se ha tocado Vercel.
