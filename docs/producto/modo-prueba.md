# Modo de prueba en Tentare Payments, igual que Shopify (26-dic-2026)

Hecho (rama `claude/modo-prueba`, sin probar contra base real): columnas, interruptor cerrado y su sección en Payments.
Con el modo activo, ningún camino cobra dinero real (un test lo vigila). Falta: comprar y pagar con las claves de prueba
(checkout y su webhook) y sacar lo comprado así de cifras y facturas. Hasta entonces no se puede activar.

Fuente: help.shopify.com/es/manual/payments/shopify-payments/testing-shopify-payments

## Lo que hace Shopify
Configuración → Pagos → Shopify Payments → Administrar → «Modo de prueba» → «Activar modo de prueba» → Guardar.
Solo tras completar la configuración de pagos. Mientras está activo no se capturan pagos reales: se paga con tarjetas
de prueba (éxito, rechazos, 3DS). El pedido lleva un aviso de prueba y no aparece en pagos ni en informes de ventas.
Es la misma tienda: no hay copia. Hay además un modo para una sola sesión de pago, desde la vista previa.

## En Tentare
Configuración → Pagos → Tentare Payments → Administrar → «Modo de prueba» → casilla y Guardar. Solo la propietaria.

- Mismo estudio, mismas tarifas y calendario. Sin botones en tarifas ni en fichas, sin estudio aparte.
- El pago de bonos y cuotas en la app y la web usa claves de prueba de Stripe; la cuenta real del estudio no se toca.
- Aviso fijo en el panel y en la pantalla de pago: «Modo de prueba. No se hará ningún cobro real».
- Lo comprado así (recibo, cuota, reservas) queda marcado como prueba y no cuenta en cobros, ingresos, facturas,
  Verifactu ni estadísticas.
- Con el modo activo, una alumna real no puede pagar de verdad (igual que en Shopify): el aviso lo dice antes de guardar.
- Después, como segundo paso: probar una sola sesión desde «Ver página de pago», sin parar los cobros reales.

Sustituye a la sección actual «Probar un pago» (dos cargos fijos de 59 €).

## Contratos
- `studios.pagos_modo_prueba boolean not null default false`; lo cambia solo el servidor, con registro de quién y cuándo.
- El modo se decide en el servidor al crear el pago y viaja en el cobro; nunca lo elige el navegador.
- `recibos.es_prueba` se fija al crear y no cambia; lo derivado (cuota, reservas) lo hereda.
- El webhook de prueba solo puede escribir filas `es_prueba`; el real nunca las toca.

## Falta para construirlo
- Claves de prueba de Stripe (secreta, publicable y firma del webhook) en el entorno. Las pone Marcos.
- Tentare Payments solo está abierto a un estudio (`lib/payments/estudios.ts`). El modo de prueba llega donde llegue
  Payments; abrirlo a todos los estudios nuevos es un paso aparte.
