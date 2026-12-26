# Modo de prueba: diseño propuesto (26-dic-2026, sin implementar)

## Decisión base: un estudio de pruebas gemelo
Cada estudio real tiene un segundo estudio ficticio. Entrar en modo de prueba es cambiar de estudio activo
(`sesion_activa`, ya existe). Los datos ya van separados por `studio_id` y RLS, así que reservas, aforo, saldo,
informes e ingresos del real no cambian.

Descartado: marcar cada fila como «de prueba» dentro del mismo estudio. Obliga a filtrar en cada consulta, informe y
tarea programada, y un filtro olvidado mezcla datos reales.

**Configuración: una sola, como en Shopify.** Allí el modo de prueba es un interruptor de pagos sobre la misma tienda,
así que la configuración no se duplica. Aquí, en modo de prueba las pantallas de configuración se pueden editar, pero
guardan en el estudio real (con un aviso que lo dice) y el gemelo se vuelve a copiar. Salir nunca pierde nada.

## Contratos de datos
- `studios.es_prueba boolean not null default false` y `studios.estudio_real_id` (único). Ambos inmutables: nunca se
  «convierte» un estudio de pruebas en real.
- Solo el servidor crea el gemelo; misma propietaria; un gemelo por estudio.
- Copia en una sola dirección, con lista cerrada de tablas: tipos de clase, salas, horarios, tarifas y sus clases,
  reglas de reserva y cancelación. Nunca clientas, recibos, reservas, credenciales ni cuentas de cobro.
- `current_studio_id()` no debe elegir el gemelo por descarte (hoy el respaldo es `order by id limit 1`).

## Barreras (en servidor o base de datos, no en la pantalla)
| Salida | En un estudio de pruebas |
|---|---|
| Stripe, datáfono, SumUp | Prohibido tener cuenta conectada; el cobro es simulado (éxito, rechazo, 3DS) |
| Facturas y Verifactu | Prohibido insertar |
| Correo, WhatsApp, push | No salen; el aviso queda visible solo en el panel |
| Tareas programadas, métricas de Tentare, plan y límites | Se excluyen |
| Página pública, buscador, app | No aparece; solo la propietaria con sesión |

El cobro simulado solo funciona si `es_prueba`, comprobado en la base de datos.

## Cambio de modo y concurrencia
`sesion_activa` es por persona, no por pestaña: otra pestaña puede quedar mostrando el modo anterior. Cada petición con
efectos envía el estudio que la pantalla cree activo y el servidor la rechaza si no coincide. Falta verificar que las
escrituras directas desde el navegador las frena RLS.

## Hito antes de cualquier PR: demo aislada
1. Entrar: aviso fijo «Estás en modo de prueba. No se realizará ningún cobro real».
2. Clienta ficticia contrata Mix 4 (dos bolsas) con pago simulado; el rechazo no da cuota.
3. Reserva y cancela a tiempo: vuelve el crédito de la bolsa correcta.
4. Salir: la configuración sigue igual.
5. El estudio real no tiene ni un cobro, reserva, aviso o cifra nueva.

Pruebas: base de datos real en CI para 2, 3 y 5 (más otro estudio que no puede ver ni tocar el gemelo, dos cambios de
modo a la vez y un webhook firmado en falso); pantallas en CI con la API simulada para 1 y 4.

## Orden
1. Columnas, creación y copia del gemelo, barreras en base de datos, con sus pruebas.
2. Cobro simulado y recorrido de la demo.
3. Aviso, entrar y salir en el panel.
4. Barreras de correos y tareas programadas, con un test que falle si aparece una salida nueva sin barrera.

Referencia: en Shopify los pedidos de prueba no cuentan en pagos ni en informes de ventas; su ayuda no explica qué pasa
con ellos al salir.
