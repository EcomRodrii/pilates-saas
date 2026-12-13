<!-- content-sha256: a8b6ff6ccde65093887b1f47cf1b6c5c792bdcb368d404d1d75254a1f69904b1; original lines: 1970-1977 -->
## Tarjeta regalo (9-oct-2026, `docs/tarjeta-regalo.md`)

Saldo en € con su propio libro (`movimientos_regalo`, solo inserción) — **pasivo, no ingreso**: no crea `recibos` ni
toca `confirmarCobro` ni las cifras. La tarjeta solo nace cuando el webhook (`lib/regalo/stripe.ts`) o la página de
vuelta ven el cobro pagado, idempotente por sesión. El código no lo lee el navegador (grant por columnas).
⚠️ El IVA y la caducidad mínima están **pendientes de gestoría**: no activar la venta en estudios reales sin cerrarlos.
Fase 2 ya acotada en el doc (Caja/POS, envío programado, bono regalado, pagar online con saldo).

<!-- verified-notes -->
