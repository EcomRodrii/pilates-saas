# Reservas por WhatsApp

Capa de conversación sobre el motor de reservas, cobros y plaza fija que ya existe. No hay motor paralelo.

## Apagado por defecto
Se activa solo con **las dos** condiciones:
- Plataforma: variable de entorno `WHATSAPP_RESERVAS_ACTIVO` (`lib/whatsapp-chat/interruptor.ts`): `estudios:<id1>,<id2>` autoriza solo a esos estudios; `1`, a todos; cualquier otra cosa, apagado. **Un piloto va siempre con `estudios:`**: la casilla la marca cada propietaria, y con `1` cualquiera podría encenderlo.
- Estudio: `chatReservas` y `reservasMenu` en `integraciones.config` (casilla en Configuración → WhatsApp).
Con el estudio sin autorizar no se consulta ninguna tabla ni función de esta capa desde el webhook de estados ni desde las conversaciones en espera (la lectura contesta una lista vacía; reanudar, 409). Autorizado, los fallos sí avisan.
Orden para encender: autorizar la migración, aplicarla, comprobarla y solo entonces poner la variable. Al apagar, un envío INCIERTO de las últimas 24 h puede quedarse sin conciliar (no se reenvía).

Opcional por estudio: `topeServicio` (mensajes de servicio entregados al mes por número; 1000 si está vacío).

**Cuándo calla el bot.** En un chat concreto: si la persona pide hablar con el estudio, o si el estudio le contesta desde la app WhatsApp Business (`smb_message_echoes`). No se reanuda solo: hay que darle a «Reanudar» en el panel. En todos los chats del número: al llegar al tope del mes (cada chat que escriba pasa a esa lista). Si no se puede leer la pausa o el recuento, no se contesta. **Excepción:** el aviso del resultado de un pago se envía siempre, porque es dinero de la persona.

Límites conocidos: un eco que trae solo teléfono no casa con un mensaje que llega solo con BSUID (o al revés), pendiente de ver con una cuenta real; si falla la escritura de un entregado, ese mensaje solo cuenta si luego llega el aviso de leído; y las conversaciones pausadas no caducan, así que conservan el teléfono o BSUID hasta que se reanudan (o se suprime la ficha vinculada).

**Cupo del mes.** Se cuentan los avisos de entrega de categoría `service` (sin repetidos; las plantillas van aparte), se avisa en el panel a los 950 (o al 95 % de un tope menor). El aviso vive solo en el panel: no hay correo ni notificación. El recuento va por detrás de los envíos en vuelo, así que puede pasarse en unos pocos; el mensaje de resultado de un pago tampoco se frena. Meta regala 1.000 mensajes de servicio al mes por número desde el 1-10-2026 y cobra cada uno de más; el reinicio es en la zona horaria de la cuenta de mensajería (aquí se usa Europe/Madrid, sin verificar). La tarifa de España y los cambios del 1-1-2027 están sin confirmar. Fuente: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/

**Falta en Meta (no hecho):** suscribir la app al campo `smb_message_echoes` del webhook (App Dashboard → WhatsApp → Configuration) y comprobar con una cuenta real que el eco llega con `to`/`to_user_id`. Sin esa suscripción, la respuesta manual NO para al bot.

## Flujo
Menú (lista interactiva): Reservar clase · Ver mis reservas (y cancelar) · Consultar mi bono · Hablar con el estudio. «Pedir plaza fija» solo aparece con su control encendido; horarios y tarifas se piden escribiendo.

**Controles aparte, apagados de serie** (mismo formato que el interruptor): `WHATSAPP_PAGOS_ACTIVO` (enlace de pago) y `WHATSAPP_PLAZA_FIJA_ACTIVO`. Se encienden cuando sus pruebas estén superadas.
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
- WhatsApp Flows: el endpoint cifrado está **implementado y apagado** (`app/api/webhooks/whatsapp/flows`, cifrado con test de ida y vuelta), pero **no está registrado ni aprobado en Meta** y la forma exacta del protocolo (cifrado, códigos 421/432, `ping`, `INIT`) viene de la documentación, sin verificar contra Meta real. Falta, y NO está hecho: crear el Flow en Meta con `docs/whatsapp-flow-reservas.json`, generar y registrar el par de claves, y una acción del motor que **envíe** el Flow (hoy se siguen usando listas). Variables: `WHATSAPP_FLOWS_PRIVATE_KEY` (PEM), `WHATSAPP_FLOWS_TOKEN_SECRET` (firma del `flow_token`), además de `META_APP_SECRET` y `WHATSAPP_RESERVAS_ACTIVO`.
- Migración `20261221100000_whatsapp_reservas.sql`: **sin aplicar en producción** (requiere autorización). El control de deriva la sigue en su propio job, «Pendiente de autorización», con fecha límite: al aplicarla o retirarla, borra su entrada de `PENDIENTES_DE_AUTORIZACION`.
- Aviso por chat tras el pago: sale del webhook del Checkout alojado (metadata `whatsappPagoId`) y de los caminos de rescate (conciliador y barrido), que buscan el enlace por alumna + clase con `checkout_session_id` anotado. El pago incrustado no aplica: un enlace de WhatsApp nunca abre Checkout incrustado.
- Salidas INCIERTAS: se concilian por el webhook de estados de Meta (`conciliar_salida_whatsapp`) solo si hay UNA coincidencia por destino (huella sha256, nunca el número) en 24 h; con varias o ninguna, siguen INCIERTAS y nunca se reenvían. Un destino BSUID solo concilia si Meta lo da en `recipient_id` (sin verificar).
- Reanudar una conversación pausada: Configuración → WhatsApp (solo con el menú encendido) lista las pausadas con el contacto enmascarado y permite reanudarlas; si no, caducan solas.
- Piloto: un estudio de prueba con número de prueba y datos ficticios antes de activar nada.
