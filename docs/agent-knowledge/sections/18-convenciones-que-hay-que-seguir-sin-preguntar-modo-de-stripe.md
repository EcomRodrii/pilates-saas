<!-- content-sha256: 95832e072ece8c41a2889908678b2f58637ba3471ea96f8bcc640e5175d41f05; original lines: 260-269 -->
- **Modo de Stripe**: el código es agnóstico (`sk_live_` y `sk_test_` funcionan igual), y
  `sk_test_XXXX` significa **«sin configurar»**, NO «modo test» — una clave de test real la
  pasa. Lo que está prohibido es mezclar: `lib/billing/modo-stripe.ts` bloquea clave live
  fuera de producción (un `npm run dev` con el `.env.local` de producción copiado cobra de
  verdad a una socia real — pasó montando esto) y clave test en producción (no falla nada:
  los recibos se marcan COBRADO y te enteras cuadrando con el banco). El guardia va en las
  **dos** puertas por las que entra dinero: `cobrarReciboOffSession` y
  `/api/stripe/checkout`. Cualquier vía nueva de cobro lo lleva también. Montaje del
  sandbox en `docs/STRIPE-MODO-TEST.md`.

<!-- verified-notes -->
