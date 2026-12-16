# Tentare Payments en Cobros

Tentare Payments permite seguir un cobro hasta Stripe y su ingreso bancario. Conserva los cargos directos en la cuenta Connect del estudio, la comisión de plataforma existente y los flujos actuales de checkout, cuotas, bonos, reservas y recibos. No crea una pasarela ni cambia tarifas.

## Qué hace

- **Transacciones:** lista paginada de PaymentIntents de la cuenta Connect y registros locales sin PI. Identifica los pagos manuales con evidencia de su origen; la ausencia de PI no convierte una tarjeta antigua en manual. Los registros locales no aportan saldo Stripe.
- **Detalle:** recibo validado contra el estudio, ficha de la clienta en Pagos y recibo de Stripe cuando existe. Comisión, neto y disponibilidad provienen de la BalanceTransaction expandida. Si falta, muestra información pendiente, sin estimar tarifas. Distingue el neto original del efecto posterior de las devoluciones.
- **Devoluciones:** totales o parciales, confirmación expresa, permisos de mover dinero y política de reembolso existentes. La solicitud y el actor autenticado se guardan antes de contactar con Stripe. El mismo UUID conserva la misma clave Stripe en los reintentos. Una operación incierta bloquea otra operación para el recibo. Fuera de 23 horas no se recrea automáticamente. Los recibos y derechos siguen confirmándose mediante el webhook existente.
- **Ingresos al banco:** saldos reales separados por moneda y payouts paginados. El desglose consulta la pertenencia exacta mediante el filtro `payout` de Stripe para ingresos automáticos. Solo se declara conciliado si todas las páginas están presentes y la suma de netos coincide exactamente. No empareja fechas ni importes.
- **Configuración:** reutiliza la conexión OAuth existente. Verificación y cuenta bancaria se editan en componentes seguros de Connect con autenticación Stripe habilitada. Solo la propietaria puede cambiar configuración o ejecutar pruebas; recepción puede ver finanzas y solicitar devoluciones conforme a los permisos actuales.

## Límites deliberados

La búsqueda de un ingreso desde un cobro examina los últimos diez ingresos automáticos. Si no encuentra una pertenencia exacta, lo dice; esto no significa que nunca se haya ingresado. Cada desglose admite hasta 500 movimientos y se marca incompleto si quedan páginas. Los payouts manuales no ofrecen esta reconciliación por API. El detalle muestra hasta cien devoluciones de Stripe; el registro propio conserva todas las solicitudes.

Los recibos antiguos sin PI almacenado no se enlazan mediante inferencias ni pueden devolverse desde esta nueva vista. El flujo anterior permanece disponible. No se incorporan disputas, exportaciones avanzadas ni métodos nuevos. Los métodos mostrados son las capacidades reales de la cuenta; un método activo en Stripe puede no estar habilitado en un checkout concreto.

El actor se conserva mediante su identificador, sin copiar su nombre en una nueva tabla. El nombre mostrado se resuelve desde la sesión o el equipo actual del mismo estudio; si no está disponible se muestra el identificador de usuario.

## Prueba de 59 €

`STRIPE_PAYMENTS_SANDBOX_SECRET_KEY` es una clave **test dedicada** configurada solo en el servidor. No sustituye `STRIPE_SECRET_KEY` ni modifica flags. Si el procesador principal está también en test, el servidor comprueba que ambas claves pertenecen a cuentas distintas antes de crear la prueba. En producción, el aislamiento live/test lo impone Stripe.

Los casos aprobado/rechazado usan los métodos de prueba de Stripe, sin customer, estudio, recibo, reserva ni email. Una marca propia permite que un evento firmado de test salga del webhook sin ejecutar entregas. Un evento live nunca se omite por esta marca. No se configura ninguna clave ni se activa ningún entorno al instalar este código.

## Migración y operación

La migración `20261216040000_payments_devoluciones.sql` es aditiva. Debe revisarse y aplicarse mediante el proceso habitual antes de usar devoluciones. El navegador solo puede leer su estudio con rol propietario o recepción; las escrituras son exclusivas del servidor. Una restricción única parcial impide dos solicitudes activas del mismo recibo.

No se ha aplicado esta migración a ningún proyecto remoto. El SQL de prueba se ejecuta únicamente sobre un PostgreSQL local vacío y revierte sus cambios. Sus funciones de sesión son stubs explícitos: prueba la política nueva, no toda la integración Supabase.

## Referencias

Se utiliza la organización conceptual de [Shopify Payments](https://help.shopify.com/es/manual/payments/shopify-payments/payouts/view-details) y el sistema visual propio del Manager. No se copia código, CSS, iconos o recursos propietarios de Shopify.

La integración usa las APIs documentadas de [componentes Connect](https://docs.stripe.com/connect/get-started-connect-embedded-components?platform=web), [gestión de cuenta](https://docs.stripe.com/connect/supported-embedded-components/account-management) y [BalanceTransactions](https://docs.stripe.com/api/balance_transactions/list). Connect.js se carga desde su origen oficial; no se redistribuye una copia del proveedor.
