# Reservas por WhatsApp

Capa de conversación sobre el motor de reservas, cobros y plaza fija que ya existe. No hay motor paralelo.

## Apagado por defecto
Se activa solo con **las dos** condiciones:
- Plataforma: variable de entorno `WHATSAPP_RESERVAS_ACTIVO=1`.
- Estudio: `chatReservas` y `reservasMenu` en `integraciones.config` (casilla en Configuración → WhatsApp).
Opcionales por estudio: `pausaHumanoHoras` (1–168; por defecto la del código).

## Flujo
Menú (lista interactiva): Reservar clase · Pedir plaza fija · Horarios y tarifas · Hablar con el estudio.
- El diálogo no guarda estado: cada botón lleva su acción (`w:…`) y el servidor lo revalida todo. Un id nunca autoriza nada.
- Solo se ofrecen clases con plaza real (`comprobarPlazaAntesDeCobrar`).
- Identificación por estudio (`whatsapp_identidades`): BSUID o teléfono único; si no, enlace de vinculación de un solo uso (30 min) con sesión de la alumna. Sin identificar solo ve menú/horarios/humano.
- Con bono/cuota: `crearReservaPublica` (motor actual). "Reserva confirmada" solo si el motor devuelve CONFIRMADA; si queda pendiente de aprobación: "Solicitud enviada". Sin plaza: se ofrece otra hora o la lista de espera, nunca se apunta sola.
- Con pago: enlace a `/whatsapp/pagar/<token>` (token aleatorio, solo se guarda su hash, caduca a los 30 min, atado a alumna+clase+tarifa) → `/api/stripe/checkout` existente. **La reserva la cierra el webhook de Stripe**, no el retorno del navegador. Pago tardío sin plaza: `pagos_clase` lo deja COMPENSADA (sin segundo cobro, aviso a recepción) y el chat dice la verdad ("no hemos podido confirmar tu plaza").
- Firma/preguntas pendientes: enlace a la web y botón "Ya lo he hecho" que retoma la misma clase.
- "Hablar con el estudio": pausa las respuestas automáticas de esa conversación.

## Envíos
Cada mensaje sale por `enviarUnaVez` (tabla `whatsapp_salidas`, mismo patrón que campañas): un resultado incierto o una excepción queda INCIERTO y **no se reenvía**. Solo se reintenta un fallo claramente recuperable, con tope.

## Conexión por estudio
Embedded Signup: tras el intercambio se comprueba en servidor cuenta, número y suscripción del webhook a la app de Tentare antes de mostrar "Conectado". Coexistencia (`is_on_biz_app`) se guarda y se informa.

## Datos
Sin saldos ni reservas para no identificadas. Sin contenido de conversaciones guardado. Ningún dato de salud va a IA. Teléfonos solo como `tel:+…`/`bsuid:…` por estudio. Borrar/anonimizar la ficha elimina identidades y enlaces (trigger). `purgar_whatsapp_reservas()` limpia caducados.

## Probado
- Unitarios (`node --test`): motor con motor falso (cuota, pago, última plaza entre dos, lista de espera, pendiente de aprobación, firma), envío único/incierto, resultado de pago tardío, verificación de conexión, flags del estudio.
- SQL (solo CI, `supabase/tests/whatsapp-reservas.test.ts`, no ejecutado en local): concurrencia de salidas, vinculación de un solo uso, mismo teléfono en dos estudios, supresión, permisos.
- No se probó con Stripe test ni con WhatsApp real. El typecheck completo se deja al CI.

## Pendiente / NO aprobado (no dar por hecho)
- Meta: Tech Provider, App Review, permisos avanzados (`whatsapp_business_management`/`messaging`), modo Live, plantilla transaccional fuera de las 24 h (el aviso de pago tras 24 h fallará como texto libre) y facturación de Meta. Nada de esto está comprobado.
- Campos de BSUID (`user_id`, `recipient`), `is_on_biz_app` y forma de `subscribed_apps`: según documentación, **sin verificar contra Meta real**.
- WhatsApp Flows: el endpoint cifrado (RSA/AES-GCM) **no está implementado**; el motor ya acepta la respuesta de un Flow (`sesion_id`) y hoy se usan listas.
- Migración `20261221100000_whatsapp_reservas.sql`: **sin aplicar en producción** (requiere autorización).
- El conciliador y el pago incrustado no propagan `whatsappPagoId`: el aviso por chat solo sale del Checkout alojado.
- Salidas INCIERTAS sin conciliación por wamid; sin botón en el panel para reanudar una conversación pausada (caduca sola).
- Piloto: un estudio de prueba con número de prueba y datos ficticios antes de activar nada.
