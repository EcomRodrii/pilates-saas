# Validación de Tentare Payments

Todas las pruebas usan datos ficticios. No se han leído sesiones ni cookies de usuarios, usado claves reales, modificado flags, aplicado migraciones remotas ni fusionado la rama.

## Comprobaciones ejecutadas

| Comprobación | Resultado observado |
| --- | --- |
| `npm test` | 13.424 pruebas: 13.393 aprobadas, 31 omitidas, 0 fallos. Ejecución anterior a los dos casos adicionales de captura parcial y cambio de moneda. |
| Payments + regresiones de entrega de planes, interpretación de recibos y reembolsos | 76 aprobadas, 0 fallos, incluidos los 21 casos actuales de Payments. |
| ESLint de los archivos afectados | Aprobado. |
| PostgreSQL local vacío: migración, RLS de dos estudios y unicidad de solicitud activa | Aprobado, transacción revertida. Funciones de sesión simuladas explícitamente: no equivale a integrar todo Supabase. |
| Tipos de módulos y rutas del servidor de Payments | Aprobado con configuración centrada en este dominio. |
| Playwright | En revisión; los resultados definitivos se registran junto a las capturas. |
| Build de producción y comprobación completa de tipos | Pendientes de completar; no se consideran aprobados por un log vacío ni por el estado «success» de un despliegue omitido. |
| Stripe sandbox real | No ejecutado: no se configuró ni utilizó una clave real. |

## Cobertura financiera

- Cobro de 59 € con comisión y neto comunicados por una BalanceTransaction; ausencia de ese movimiento sin calcular una comisión sugerida.
- Captura parcial: distingue lo autorizado de lo efectivamente cobrado. No presenta comisiones de otra moneda como si perteneciesen a la moneda del cobro.
- Efectivo y Bizum manual fuera del saldo Stripe. Una tarjeta antigua sin PI no se declara manual automáticamente. Un adeudo devuelto por el banco se interpreta con la regla canónica de deuda.
- Dos cobros que aportan 99 €, menos 2,50 € de comisiones y 10 € devueltos: ingreso exacto de 86,50 €. Las páginas incompletas, diferencias de moneda o importe y payouts manuales no se declaran conciliados.
- Devolución parcial reintentada, cambio de importe bajo el mismo UUID, resultado de red incierto, operación que supera 23 horas y exceso sobre el disponible. El adaptador de Stripe se prueba con una respuesta perdida después de crear la devolución: un único reembolso para la misma clave.
- Clave sandbox dedicada; comprobación de marca solo para eventos test; payloads sin referencias de entrega, cliente, recibo, reserva o email.

## Pendiente antes de considerar un lanzamiento

Completar build/tipos y la validación Playwright final; ejecutar la integración completa sobre un Supabase local aislado y la prueba real en una cuenta sandbox de Stripe. Verificar con esa cuenta los permisos efectivos del Connect existente, los componentes de verificación/cuenta bancaria y el cierre del ciclo webhook → recibo → derechos de cuota/bono/reserva. Los mocks de navegador no prueban esa integración externa.

Las limitaciones de producto —payouts manuales, historial más antiguo que los diez ingresos examinados y recibos sin PI— están explicadas en [la documentación de la versión](tentare-payments-v1.md), además de en la interfaz. Disputas, exportaciones avanzadas y métodos nuevos quedan fuera de esta fase.
