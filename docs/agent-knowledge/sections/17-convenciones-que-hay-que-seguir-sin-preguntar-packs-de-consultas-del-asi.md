<!-- content-sha256: 4719d30e7dc1fa6025dddbaef36904208b50d77b0279124c0f4687bffb97db1c; original lines: 250-259 -->
- **Packs de consultas del asistente** (6-oct-2026): Tentare cobrando al estudio, así que van
  por la cuenta de PLATAFORMA (como la suscripción SaaS), nunca por Connect. Catálogo en
  `lib/asistente/packs.ts` (`price_data`, sin productos en Stripe). El pack lo crea SOLO
  `/api/billing/webhook` (`lib/asistente/packs-libro.ts`, idempotente por sesión de Checkout)
  y, si el webhook no entrega, el conciliador de cobros; la página de vuelta solo lee.
  `/api/stripe/webhook` los ignora por `origen: 'ia_pack'`. Reembolso TOTAL o disputa perdida →
  `REEMBOLSADO` (lo gastado no vuelve); un reembolso que llega antes que el alta deja una
  lápida. ⚠️ Ese destino necesita `checkout.session.completed` aunque Sentry avise de ruido:
  sin él no se acredita ningún pack. Quién gasta qué lo decide `ia_cerrar_consulta` (cuota
  del mes → packs por caducidad), no la ruta.
<!-- verified-notes -->
