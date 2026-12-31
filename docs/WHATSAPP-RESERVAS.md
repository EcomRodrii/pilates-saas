# Reservas por WhatsApp

Capa de conversación sobre el motor de reservas, cobros y plaza fija que ya existe. No hay motor paralelo.

## Apagado por defecto
Se activa solo con **las dos** condiciones:
- Plataforma: variable de entorno `WHATSAPP_RESERVAS_ACTIVO` (`lib/whatsapp-chat/interruptor.ts`): `estudios:<id1>,<id2>` autoriza solo a esos estudios; `1`, a todos; cualquier otra cosa, apagado. **Un piloto va siempre con `estudios:`**: la casilla la marca cada propietaria, y con `1` cualquiera podría encenderlo.
- Estudio: `chatReservas` y `reservasMenu` en `integraciones.config` (casilla en Configuración → WhatsApp).
Con el estudio sin autorizar no se consulta ninguna tabla ni función de esta capa desde el webhook de estados ni desde las conversaciones en espera (la lectura contesta una lista vacía; reanudar, 409). Autorizado, los fallos sí avisan.
Orden para encender: autorizar la migración, aplicarla, comprobarla y solo entonces poner la variable. Al apagar, un envío INCIERTO de las últimas 24 h puede quedarse sin conciliar (no se reenvía).

Opcional por estudio: `topeServicio` (mensajes de servicio entregados al mes por número; 995 como máximo y por defecto, se puede bajar). Reservar por WhatsApp solo va con los planes Estudio y Cadena.

**Cuándo calla el bot.** En un chat concreto: si la persona pide hablar con el estudio, o si el estudio le contesta desde la app WhatsApp Business (`smb_message_echoes`). No se reanuda solo: hay que darle a «Reanudar» en el panel. En todos los chats del número: al llegar al tope del mes (cada chat que escriba pasa a esa lista y, mientras queden mensajes del cupo de Meta, recibe una vez el enlace a la app; con el cupo de serie son los últimos 5). Si no se puede leer la pausa o el recuento, no se contesta. **Excepción:** el aviso del resultado de un pago se envía siempre, porque es dinero de la persona.

Límites conocidos: un eco que trae solo teléfono no casa con un mensaje que llega solo con BSUID (o al revés), pendiente de ver con una cuenta real; si falla la escritura de un entregado, ese mensaje solo cuenta si luego llega el aviso de leído; y las conversaciones pausadas no caducan, así que conservan el teléfono o BSUID hasta que se reanudan (o se suprime la ficha vinculada).

**Cupo del mes.** Se cuentan los avisos de entrega de categoría `service` (sin repetidos; las plantillas van aparte), se avisa en el panel a los 950 (o al 95 % de un tope menor). El aviso vive solo en el panel: no hay correo ni notificación. El recuento va por detrás de los envíos en vuelo, así que puede pasarse en unos pocos; el mensaje de resultado de un pago tampoco se frena. Meta regala 1.000 mensajes de servicio al mes por número desde el 1-10-2026 y cobra cada uno de más; el reinicio es en la zona horaria de la cuenta de mensajería (aquí se usa Europe/Madrid, sin verificar). La tarifa de España y los cambios del 1-1-2027 están sin confirmar. Fuente: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/

**Falta en Meta (no hecho):** suscribir la app al campo `smb_message_echoes` del webhook (App Dashboard → WhatsApp → Configuration) y comprobar con una cuenta real que el eco llega con `to`/`to_user_id`. Sin esa suscripción, la respuesta manual NO para al bot.

## Flujo
Menú (lista interactiva): Reservar clase · Ver mis reservas (y cancelar) · Consultar mi bono · Hablar con el estudio. «Pedir plaza fija» solo aparece con su control encendido; horarios y tarifas se piden escribiendo.

**Controles aparte, apagados de serie** (mismo formato que el interruptor): `WHATSAPP_PAGOS_ACTIVO` (enlace de pago) y `WHATSAPP_PLAZA_FIJA_ACTIVO`. Se encienden cuando sus pruebas estén superadas.
- «Reservar» (o un texto con día u hora: «mañana a las 18:00», «el viernes») enseña de golpe los huecos; cada fila es ya una clase. Si no caben, la última fila lleva a actividad → día → hora.
- La confirmación enlaza a «Mis reservas» de la app (pide entrar). El chat no lleva QR ni código: se puede reenviar.
- Tras entrar desde el enlace «confirma que eres tú», la app vuelve sola a ese enlace; al terminar hay botón «Volver a WhatsApp».
- Las reservas hechas desde el chat llevan id `res-wa-…` (`lib/reservas-canal.ts`) y el panel las enseña como «por WhatsApp». No marca las pagadas por enlace ni las plazas fijas.
- El diálogo no guarda estado: cada botón lleva su acción (`w:…`) y el servidor lo revalida todo. Un id nunca autoriza nada.
- Solo se ofrecen clases con plaza real (`comprobarPlazaAntesDeCobrar`).
- Identificación por estudio (`whatsapp_identidades`): el teléfono solo no basta, aunque esté en una única ficha. La primera vez se confirma con un enlace de un solo uso (30 min) y la sesión de la alumna; vinculada, no se repite. Se vuelve a pedir si Meta trae otro identificador (BSUID), o, sin él, si el número sale de su ficha, aparece en otra o pasan 60 días sin escribir. También si Meta avisa de un cambio de número o de identificador (aviso de sistema [documentado por Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/system), `user_changed_number` y `user_changed_user_id`, sin probar con una cuenta real; el cambio de nombre de usuario no genera aviso). Sin identificar: menú, horarios generales y hablar con el estudio. Con el menú encendido, los botones del chat anterior abren el menú nuevo.

- Con bono/cuota: `crearReservaPublica` (motor actual). "Reserva confirmada" solo si el motor devuelve CONFIRMADA; si queda pendiente de aprobación: "Solicitud enviada". Sin plaza: se ofrece otra hora o la lista de espera, nunca se apunta sola.
- Con pago: enlace a `/whatsapp/pagar/<token>` (token aleatorio, solo se guarda su hash, caduca a los 30 min, atado a alumna+clase+tarifa) → `/api/stripe/checkout` existente. **La reserva la cierra el webhook de Stripe**, no el retorno del navegador. Pago tardío sin plaza: `pagos_clase` lo deja COMPENSADA (sin segundo cobro, aviso a recepción) y el chat dice la verdad ("no hemos podido confirmar tu plaza").
- Firma/preguntas pendientes: enlace a la web y botón "Ya lo he hecho" que retoma la misma clase.
- "Hablar con el estudio": pausa las respuestas automáticas de esa conversación.

### Dos chats, y qué enciende cada uno

| | Chat de botones (anterior) | Menú de reservas (nuevo) |
| --- | --- | --- |
| Se enciende con | la casilla del chat del estudio | la casilla del chat **y** la del menú **y** `WHATSAPP_RESERVAS_ACTIVO` |
| Datos de la ficha | no los lee ni los enseña, ni reconoce por el teléfono | solo tras confirmar con la cuenta |
| Reservar y cancelar | no: manda el enlace a la app del estudio | sí, ya identificada |
| Público y consultas | «quiero probar» (con próximas clases y precios) y otra consulta, que se guardan con teléfono, nombre de perfil y texto | horarios, tarifas, hablar con el estudio |

Con la casilla del chat marcada, si falta la del menú o la autorización de plataforma, contesta el chat de botones; sin la casilla del chat no contesta ninguno. Plaza fija y pago tienen además su propio interruptor. El de pago solo corta la creación de enlaces: uno ya enviado sirve hasta que caduca. «Ya voy a clase» del chat de botones manda a la app y ya no abre consulta. Los Flows piden lo mismo que el menú (y hoy nada los envía). «Conectar WhatsApp» (Embedded Signup) no depende de estos interruptores: aparece si el entorno tiene `NEXT_PUBLIC_META_APP_ID` y `NEXT_PUBLIC_META_CONFIG_ID` y el estudio está en `NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS` (el servidor responde 403 al resto).

## Envíos
Cada mensaje sale por `enviarUnaVez` (tabla `whatsapp_salidas`, mismo patrón que campañas): un resultado incierto o una excepción queda INCIERTO y **no se reenvía**. Solo se reintenta un fallo claramente recuperable, con tope.

## Conexión por estudio
Embedded Signup: tras el intercambio se comprueba en servidor cuenta, número y suscripción del webhook a la app de Tentare antes de mostrar "Conectado". Coexistencia (`is_on_biz_app`) se guarda y se informa.

## Datos
Sin saldos ni reservas para no identificadas. El menú nuevo no guarda el contenido de las conversaciones; el chat de botones guarda el texto de las consultas en `consultas_contacto`. Ningún dato de salud va a IA. Teléfonos solo como `tel:+…`/`bsuid:…` por estudio. Borrar/anonimizar la ficha elimina identidades y enlaces (trigger). `purgar_whatsapp_reservas()` limpia caducados.

Un número sin verificar no comparte consulta: cada mensaje queda como una consulta propia en la bandeja, encabezada «Número no verificado.», y el estudio recibe aviso de que hay consultas sin necesidad de uno por cada mensaje. El nombre de perfil no identifica a nadie.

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
- Reanudar una conversación pausada: Configuración → WhatsApp lista las pausadas con el contacto enmascarado y permite reanudarlas (con el chat de reservas encendido). No se reanudan solas.
- Piloto: un estudio de prueba con número de prueba y datos ficticios antes de activar nada.

## Meta: precios y requisitos (leído el 25-12-2026, web pública sin sesión)

**Precios** ([fuente](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/)):

| Dato | Lo que dice Meta |
| --- | --- |
| Cupo | 1.000 mensajes de servicio gratis al mes **por número**, desde el 1-10-2026; no se acumulan. |
| Reinicio | A las 00:00 de la zona horaria de la cuenta de mensajería (Messaging account). Tentare cuenta en `Europe/Madrid`: **comprobar la zona de cada cuenta**. |
| A partir del 1.001 | Cada mensaje de servicio entregado se cobra (`pricing.type` = `regular`). |
| Sin método de pago | Se entregan los del cupo; **los siguientes no se entregan**. |
| Recibir | Los mensajes de la persona al negocio no se cobran. |
| Tarifa de España en EUR | **No consta** en el texto de la página. Está en los ficheros enlazados en la [tabla de tarifas](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/#rate-cards-and-volume-tiers), fila **EUR**: «Tarifas en EUR» (CSV), «Tarifas y niveles de volumen en EUR» (PDF) y «Tarifas en EUR a partir del 1 de enero de 2027». Los enlaces directos son temporales: abrirlos desde esa tabla. No se han descargado. |
| 1-1-2027 | Cambios anunciados para USD, INR, IDR y Colombia. Hay una tarifa EUR con efecto 1-1-2027 (`.xlsx`) no leída: si cambia la de España, **no consta**. |

**Coste por estudio**: 0 € de Meta hasta 1.000 mensajes de servicio al mes (el tope de serie de Tentare se para ahí). Por encima, la tarifa de España (pendiente) × mensajes. Las plantillas fuera de la ventana de 24 h se cobran aparte según su categoría.

**Tech Provider** ([fuente](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers)): app de Meta con el caso de uso WhatsApp y portfolio de empresa; **verificación de la empresa**; **App Review** con acceso avanzado a `whatsapp_business_messaging` y `whatsapp_business_management`, con dos vídeos (enviar un mensaje desde la app y verlo recibido en WhatsApp; crear una plantilla), además de icono, política de privacidad y categoría. Plazos: **no constan**. Cada estudio tiene que poner su tarjeta en su cuenta de WhatsApp Business.

**Coexistencia** ([fuente](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users), actualizada el 7-12-2026): requiere ser Tech Provider o Solution Partner y la app WhatsApp Business ≥ 2.24.17; suscribir `account_update`, `history`, `smb_app_state_sync` y `smb_message_echoes`; sincronizar contactos e historial en las 24 h siguientes o hay que desconectar; se desconecta desde la app del móvil (Ajustes > Cuenta > Plataforma de empresa) y también por inactividad (~14 días el móvil); no admite grupos; desactiva mensajes temporales, ubicación en vivo y listas de difusión.

**Lo que aún no está en el código para coexistencia**: la ventana de Meta la ofrece solo con `NEXT_PUBLIC_META_COEXISTENCIA=1` (apagado); no se hace la sincronización de contactos/historial de las 24 h ni se atienden `account_update` (desconexiones), `history` ni `smb_app_state_sync`.

## Inventario de nuestra cuenta de Meta (solo mirar, sin cambiar nada)

1. `business.facebook.com` → Configuración → Centro de seguridad: ¿empresa **verificada**? Anota el estado y el nombre legal.
2. `developers.facebook.com/apps` → la app de Tentare: modo (desarrollo o activo), caso de uso WhatsApp, portfolio vinculado.
3. En la app → Casos de uso → WhatsApp → *Tech Provider onboarding*: qué pasos salen completados.
4. Revisión de la app → Permisos: nivel (estándar o avanzado) de `whatsapp_business_messaging` y `whatsapp_business_management`.
5. Facebook Login for Business → Configuraciones: que exista la de Embedded Signup (su ID es `NEXT_PUBLIC_META_CONFIG_ID`) y los dominios permitidos.
6. WhatsApp → Configuración: URL del webhook y campos suscritos.
7. WhatsApp Manager: cuentas, números, calidad, zona horaria y método de pago.
8. En Vercel, qué variables existen (sin copiar valores): `NEXT_PUBLIC_META_APP_ID`, `NEXT_PUBLIC_META_CONFIG_ID`, `META_APP_ID`, `META_APP_SECRET`, token de verificación del webhook.

## Pasos para Lab (después, con datos ficticios; nada de esto se ha probado)

**Antes**: entorno que no sea producción, con la migración `20261221100000` aplicada en una base desechable; un número de prueba de Meta; Stripe en modo prueba.

1. Todo apagado: un mensaje al número no produce reservas ni filas nuevas.
2. Encender `WHATSAPP_RESERVAS_ACTIVO=estudios:<id>` y «Reservas con menú» en un estudio ficticio. Vincular un teléfono.
3. Reservar: el resumen muestra coste, saldo y plazo; al confirmar, el saldo coincide con el de la app.
4. Pulsar dos veces «Sí, confirmar» y reenviar el mismo webhook: una sola reserva y una sola respuesta.
5. Firma del webhook mal: 401/403 y nada escrito.
6. Cortar la respuesta de Meta al enviar: no se reenvía sola.
7. «Hablar con el estudio»: el bot calla (también en botones antiguos); sale **una** entrada en el panel; reanudar y vuelve.
8. Tope a 3: al cuarto mensaje calla y el chat aparece en el panel.
9. Mismo teléfono en dos estudios: cada uno ve solo su ficha.
10. Con `WHATSAPP_PAGOS_ACTIVO`, pago de prueba con Stripe test: una compra, un resultado.
11. Con `WHATSAPP_PLAZA_FIJA_ACTIVO`, pedir plaza fija y cancelar una sola fecha: la serie sigue.
12. Con cuenta Tech Provider y número real de pruebas: coexistencia, eco del móvil (¿trae teléfono, BSUID o ambos?), desconexión y número no apto.

## Cómo se apaga

Quitar el estudio de `WHATSAPP_RESERVAS_ACTIVO` (o borrar la variable) y redesplegar. Desde el panel, sin desplegar: desmarcar «Reservas con menú» o desconectar WhatsApp.

## Pruebas de la fase 1

«CI» = las ejecuta la integración continua del PR (las de `supabase/tests`, contra una base desechable); el run se ve en los checks del PR. «Local» = `node --test`. Nada se ha probado contra Meta ni Stripe reales: eso es de Lab.

| Prueba | Evidencia | Dónde | Lo que no cubre |
| --- | --- | --- | --- |
| Última plaza: dos reservas a la vez por la función que usan app y chat | `supabase/tests/whatsapp-reservas.test.ts` «última plaza pedida a la vez…»; `lib/whatsapp-chat/motor.test.ts` «dos personas a por la última plaza» | CI y local | El recorrido completo del chat contra la base de datos: sin probar |
| Webhook repetido | `lib/whatsapp-chat/salidas.test.ts` «un envío correcto sale una vez…» y «dos ejecuciones a la vez…»; `whatsapp-reservas.test.ts` «20 reservas simultáneas de la misma salida» (ya en #3211) | CI y local | Reentrega real de Meta |
| Botón repetido: dos reservas simultáneas de la misma persona | `whatsapp-reservas.test.ts` «el mismo botón…»; `motor.test.ts` «un segundo toque no cancela otra» (seguidos, no a la vez) | CI y local | Móvil real |
| Firma | `lib/meta-firma.test.ts`; `lib/whatsapp-chat/webhook-estados.test.ts` «firma que no casa» | Local | Firma generada por Meta |
| Envío incierto | `salidas.test.ts` «timeout con la llamada en vuelo…»; `whatsapp-reservas.test.ts` «resultado INCIERTO…» y «conciliar…» (ya en #3211) | CI y local | Corte real contra Meta |
| Cancelar una fecha: la plaza fija sigue activa y otra semana confirmada, y la espera avanza una vez | `whatsapp-reservas.test.ts` «cancelar UNA fecha de una plaza fija…» | CI | Que el motor siga generando la serie: sin probar |
| Una fecha de plaza fija: recuperación según plazo | `lib/whatsapp-chat/plaza-fija-recuperacion.test.ts`; `lib/recuperaciones/semana-es-la-ventana-contrato.test.ts` | Local | Contra base de datos |
| Pago duplicado | `supabase/tests/whatsapp-pago-reintento.test.ts` «el webhook reentregado…» y `reserva-tras-pago-ya-reservada.test.ts` (ya en #3211 o antes) | CI | Stripe de prueba |
| Pago abandonado | `lib/billing/barrido-pagos-clase.test.ts` «ABIERTO abandonado…» (ya existía) | Local | Stripe de prueba |
| Pago tardío | `whatsapp-pago-reintento.test.ts` «el aforo se agota entre el enlace y el pago…»; `lib/whatsapp-chat/pago-resultado.test.ts` «pago tardío sin plaza» (ya en #3211) | CI y local | Stripe de prueba |
| Mismo teléfono en dos estudios | `whatsapp-reservas.test.ts` «el mismo teléfono en dos estudios…» (ya en #3211) | CI | — |
| «Conectar WhatsApp»: nueva sin verificar no pisa la actual, ni con la lectura fallida | `lib/whatsapp-chat/embedded-signup-ruta.test.ts` | Local | Ventana real de Meta |
| Ficha única sin vincular: no se reconoce; vinculada, sí | `lib/whatsapp-chat/identidad.test.ts` | Local y CI | El recorrido del chat contra la base de datos: sin probar |
| Número que cambia de dueña (ficha corregida u otro BSUID): se vuelve a pedir el enlace | `identidad.test.ts`; `whatsapp-reservas.test.ts` «confirmar sustituye lo deducido…» | Local y CI | Número aún en la ficha anterior y sin BSUID: ver Pendiente |
| Confirmada solo por teléfono: caduca a los 60 días sin escribir | `identidad.test.ts`; SQL «…se olvida lo anotado» (la confirmación renueva `vista_en`) | Local y CI | — |
| Aviso de Meta de cambio de número o usuario: borra la confirmación | `identidad.test.ts`; `webhook-estados.test.ts` | Local y CI | Sin probar que Meta mande ese aviso |
| Mismo teléfono en dos estudios: lo confirmado en uno no vale en otro | `identidad.test.ts`; `whatsapp-reservas.test.ts` «el mismo teléfono en dos estudios» | Local y CI | — |

## Pendiente

- Las conversaciones pausadas no caducan (guardan teléfono o BSUID hasta que se reanudan o se suprime la ficha).
- El id de mensaje de Meta (`wamid`) que guardan salidas y entregados puede llevar codificado el número; no se ha comprobado. La supresión de la ficha no lo borra: caduca por la purga.
- Las fichas con el número se anotan en el primer mensaje sin BSUID tras confirmar, no al confirmar: un cambio de ficha hecho entre ambos momentos no se detecta. Antes de encender, anotarlo al confirmar.
- La página de confirmación no dice qué número se vincula: antes de encender, mostrarlo en parte y avisar de que solo se confirme un enlace pedido por una misma.
- **Riesgo que queda (para Marcos):** si un número cambia de dueña, Meta no manda su identificador ni avisa, el estudio no toca la ficha y la nueva escribe antes de que pasen 60 días del último mensaje de la anterior, se la reconocerá como a la anterior.
- Sin BSUID, un número compartido por dos personas es de quien lo confirmó la última vez: la otra, al confirmar, se lo queda.
- El aviso «ya sé quién eres» tras vincular va al BSUID (envío sin probar contra Meta) y solo mira la pausa de esa referencia.
- El formulario de Flows reconstruye el contacto solo con el teléfono; hoy no se envía ningún Flow.
- Sin probar: los borrados a 100 días de la purga (salidas y enlaces de pago).
