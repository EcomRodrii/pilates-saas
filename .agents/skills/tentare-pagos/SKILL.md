---
name: tentare-pagos
description: Stripe, Connect, webhooks, cobros, recibos, bonos, devoluciones, facturación o cualquier cambio que afecte saldos y estados de pago. Actívala por intención y por rutas billing/Stripe.
---

# Dinero y facturación de Tentare

1. Combina esta skill con `tentare-supabase` si cambia persistencia/permisos, y con `tentare-reservas` si el pago crea o modifica una reserva.
2. Consulta en `docs/agent-knowledge/INDEX.md` todas las secciones `pagos` relevantes y sigue el flujo desde solicitud hasta confirmación del proveedor, webhook, idempotencia y estado persistido.
3. Comprueba fallos parciales, reintentos, concurrencia, idempotencia, duplicados y compensaciones. No marques un pago como confirmado antes de la evidencia del servidor/proveedor.
4. Distingue mocks, tests de sandbox y cobros reales; informa cuál se ejecutó. No uses producción para probar.
5. Ejecuta las regresiones unitarias y de integración disponibles; conserva saldos históricos y no introduzcas escrituras optimistas.
