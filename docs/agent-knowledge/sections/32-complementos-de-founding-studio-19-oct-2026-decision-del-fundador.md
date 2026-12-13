<!-- content-sha256: b6f78bb64af943043202d8cbf352be54d00411755f1aac8b1e288802b4a2b58d; original lines: 1459-1488 -->
## Complementos de Founding Studio (19-oct-2026, decisión del fundador)

Founding Studio de pago (BASE, 29 €) deja de traer **Centro de Control (9 €), Sustituciones
automáticas (6 €) y Redacción con IA (9 €)** para quien lo contrata desde ese día: se suman como
líneas de la MISMA suscripción de Stripe (29 + 9 = 38 €/mes). Catálogo y precios en `ADDONS`
(`lib/billing/entitlements.ts`); el «Pregúntale a Tentare» sigue en todos los planes.

- **Quién paga aparte lo decide `studios.regimen_addons`**, que solo enciende el webhook cuando la
  suscripción llega con `metadata.regimen = 'addons'` (lo pone el checkout nuevo). Quien ya pagaba
  Founding se queda en `false` y lo conserva todo (`BASE_COMPLETO`); el Founding gratis y la prueba,
  también. `studios.addons` lo escriben el webhook y `/api/billing/addons` leyendo las líneas REALES
  de Stripe; el navegador no tiene permiso de escritura en ninguna de las dos (migr `20261019175741`).
- ⚠️ **Toda puerta de un complemento lee el plan con `COLUMNAS_PLAN` + `planDeFila`**, nunca
  `select('plan, subscription_status')` ni `tieneFeature({ plan, … })` a mano: sin las columnas,
  `entitlementsDe` cae en el Founding completo y regala el complemento. Lo vigila
  `lib/billing/addons-puertas.test.ts`. Un complemento se cierra aunque `BILLING_ENFORCED` esté
  apagado (`evaluarFeature`).
- **El plan de una suscripción es la línea con precio de plan, no `items[0]`**
  (`lib/billing/lectura-suscripcion.ts`). El webhook relee la suscripción de Stripe (la foto del
  evento puede ser vieja) y, si el plan ya no es Founding, quita las líneas de complemento que
  sobren: Estudio y Cadena los incluyen.
- ⚠️ **El portal de Stripe no cambia de plan una suscripción con varias líneas.** Founding → Estudio
  va por `/api/billing/cambiar-plan` (botón «Pasarme a Estudio» en Suscripción → Complementos): UNA
  actualización (plan → Estudio, líneas de complemento borradas), mismo intervalo o 409, nunca con la
  baja programada (la diferencia iría a una factura que no llega) ni con una línea que no sea nuestra
  (`itemsParaPasarAEstudio`). Bajar de Estudio y pasar a Cadena siguen por el portal y el checkout.
- Precios en Stripe: `STRIPE_PRICE_ADDON_DECISIONES`, `_SUSTITUCIONES`, `_IA` (mensuales). Sin los
  tres (`complementosALaVenta`), el checkout sigue vendiendo el Founding completo. Un
  complemento sin su precio sale como «Muy pronto» y la ruta contesta 503.

<!-- verified-notes -->
