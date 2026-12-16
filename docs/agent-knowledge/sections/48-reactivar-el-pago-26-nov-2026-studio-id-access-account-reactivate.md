<!-- content-sha256: af84d29ecb14b2f110cb26a4e6a7794166ab4037e6a9c1bd9c13be65392a5aee; original lines: 1990-1997 -->
## Reactivar el pago (26-nov-2026, `/studio/<id>/access_account/reactivate`)

Con el panel cerrado (`bloqueado`), la propietaria cae en esta pantalla (copia de la de Shopify) y paga dentro (Checkout
`ui_mode: 'elements'`, misma ruta, cerrojos y webhook que /suscripcion). A quién se enseña: `lib/billing/reactivar.ts`
(Cadena, sede secundaria y quien no es propietaria van a /suscripcion). El `<id>` de la URL no autoriza nada: manda la sesión.
Dentro solo tarjeta (con Apple Pay y Google Pay como botones); la autorización del cobro va junto al botón. Abrirla no gasta el descuento de reseñas (`alojado` → página de Stripe al pulsar). ⚠️ /suscripcion «a secas» se decide
mirando la dirección al contestar: por un enlace interno la vista se monta antes de que cambie.

<!-- verified-notes -->
