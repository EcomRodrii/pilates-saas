# Revisión de la app de Meta (App Review): qué pedir, qué decir y qué grabar

Borrador a 2-dic-2026. Lo hace una persona con acceso de administrador (el formulario y la subida del vídeo son tuyos). Todo lo que
sigue describe **lo que el código de Tentare hace hoy**: Meta compara el vídeo con lo que pides, y pedir o describir de más es
motivo habitual de rechazo. Sin datos reales de nadie: usar cuenta de prueba y datos inventados.

## 0. Tres hallazgos antes de grabar (leer primero)

1. **Meta pide DOS vídeos distintos (comprobado en tu panel el 2-dic, Casos de uso → Hacerte proveedor de tecnología).**
   - `whatsapp_business_messaging`: un vídeo donde se vea **enviar un mensaje desde tu aplicación** a un número de WhatsApp **y
     recibirlo** en WhatsApp (web o móvil).
   - `whatsapp_business_management`: **llamadas de prueba a la API** (Meta da su colección de Postman) y **un vídeo aparte creando y
     guardando una plantilla de mensaje en WhatsApp Manager**. Meta lo dice así: «puedes utilizar WhatsApp Manager». Es decir, ese
     vídeo NO tiene que salir de Tentare. (Una versión anterior de este fichero decía lo contrario: estaba equivocada.)
   Tentare, por su lado, no crea plantillas por API: solo ENVÍA las que cada estudio tiene aprobadas. No digas en el formulario
   que Tentare «gestiona plantillas»; di la verdad (lee los activos de la cuenta y suscribe la app) y enseña el vídeo que Meta pide.
   Los datos de las llamadas de prueba pueden tardar **hasta 24 h** en aparecer en el formulario.
2. **`business_management` no se usa en el código.** Las llamadas a Meta son solo: enviar mensajes (`/{phone}/messages`), leer
   nombre verificado y número (`/{phone}?fields=verified_name,display_phone_number`), comprobar el WABA (`/{waba}?fields=id`),
   canjear el código (`/oauth/access_token`) y suscribir la app al WABA (`/{waba}/subscribed_apps`). Pide **solo**
   `whatsapp_business_messaging` y `whatsapp_business_management`. `META_SETUP.md` lista `business_management` como necesario
   para el token de usuario del sistema: **sin verificar**; confírmalo en el dashboard (el propio diálogo de «Creador de
   registro insertado» decía que pide solo los dos de WhatsApp). Pedir uno que no se usa se rechaza.
3. **El código no registra el número del cliente** (`POST /{phone}/register` con PIN de 6 dígitos): no existe en `lib/` ni en
   `app/api/integrations/whatsapp/`, aunque la guía de Meta lo da como paso 3 del alta como proveedor. Puede que con Embedded
   Signup el número ya quede operativo, o puede que no. **Hay que probarlo con el número de prueba antes de grabar**: si
   falla, es trabajo de código pendiente y el vídeo no puede enseñar un envío que no funciona.

## 1. Qué pedir

| Permiso | Para qué lo usa Tentare (verdad) |
|---|---|
| `whatsapp_business_messaging` | Enviar a las alumnas de cada estudio: recordatorio de clase, aviso de hueco libre, aviso a la instructora, y respuestas del chat de reservar y cancelar. Recibir mensajes y estados por webhook. |
| `whatsapp_business_management` | Al conectar un estudio: leer el nombre verificado y el número, comprobar su cuenta de WhatsApp Business y suscribir la app a sus eventos (`subscribed_apps`). |

Webhook: campo `messages`.

## 2. Descripción del caso de uso (para pegar en el formulario, en inglés)

> Tentare is management software for Pilates and wellness studios in Spain. Each studio connects its own WhatsApp Business
> account to Tentare through Embedded Signup. Tentare then sends that studio's members service messages about classes they have
> booked (class reminder, a freed spot for someone on the waitlist) and lets members book or cancel their own classes by
> replying to the studio's WhatsApp number with buttons. Tentare does not send messages to people who are not members of the
> studio, does not create or edit message templates (each studio creates its own in WhatsApp Manager), and never shares one
> studio's data with another. Each studio can turn the chat off at any time.

## 3. Justificación por permiso (inglés, corto)

**whatsapp_business_messaging** — «Studios use Tentare to remind members of classes they booked, tell a waitlisted member a spot
opened, and let members book or cancel a class by replying in the chat. Messages are only sent to members of that studio, from
that studio's own number. Outside the 24-hour window only pre-approved templates are used. Replies to members are sent only
within the 24-hour window after they write.»

**whatsapp_business_management** — «During Embedded Signup we read the verified business name and phone number of the account
the studio authorizes, verify the account ID, and subscribe our app to that account's webhooks so delivery and incoming-message
events reach the right studio. We do not create, edit or delete templates, and we do not change account settings.»

## 4. Guion del vídeo (4-6 minutos, voz o subtítulos en inglés, pantalla completa, sin datos reales)

Requisitos: usar una cuenta **tester** de la app, el **número de prueba de Meta** y datos inventados. No mostrar tokens, el App
Secret ni el panel de variables de Vercel. Grabar en `www.tentare.app`, no en local.

| Min | Qué se ve | Qué decir |
|---|---|---|
| 0:00 | Panel de Tentare de un estudio de pruebas, Configuración → Cómo me comunico → WhatsApp | «This is a studio owner in Tentare. She will connect her WhatsApp Business account.» |
| 0:30 | Botón «Conectar con Meta» → popup de Embedded Signup → **se ven los permisos que se piden** | «The owner logs in with Facebook and grants the two WhatsApp permissions.» |
| 1:30 | Vuelta al panel: «WhatsApp conectado», nombre verificado y número | `whatsapp_business_management`: «Tentare reads the verified name and number and subscribes to the account's events.» |
| 2:15 | Meta → webhook: el evento llega (o la fila de salud de la integración en el panel) | «Incoming events are delivered to the studio's connection.» |
| 2:45 | El estudio tiene una clase mañana; se dispara el recordatorio; **en el móvil de pruebas llega el WhatsApp** | `whatsapp_business_messaging`: «The member receives a reminder of her class.» |
| 3:30 | En el móvil escribe «cancelar» → llegan los botones → «Sí, cancelar» → mensaje de confirmación; en el panel, la reserva cancelada | «The member cancels by replying; Tentare answers with buttons within the 24-hour window.» |
| 4:30 | Panel: casilla para apagar el chat | «The studio can turn this off at any time.» |

No incluir: crear plantillas, ads, ni nada que Tentare no haga.

## 4.bis Estado real de tu solicitud (2-dic-2026, leído en el panel de Meta)

- La solicitud existe pero está **«Sin enviar»** y lleva `whatsapp_business_messaging`, `whatsapp_business_management` y `public_profile`
  (no lleva `business_management`: bien). **No se ha enviado nada.**
- Verificación de la empresa: **aprobada.**
- Ajustes básicos de la app: **rellenados el 2-dic** la URL de privacidad (`/privacidad`), la de condiciones (`/terminos`), la de
  instrucciones de eliminación de datos (`/privacidad`, que nombra la supresión y `privacidad@tentare.app`) y la categoría
  «Empresa y páginas». **Falta el icono de 1024×1024**: `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png`.
- Meta revisa, además de lo nuevo, icono, nombre, URL de privacidad y URL de eliminación de datos.

## 5. Lo que Meta suele pedir además (comprobar que existe)

- **Política de privacidad:** hay `/privacidad` (hay que revisar que nombra WhatsApp/Meta como encargado y los datos que se tratan).
- **Condiciones y soporte:** hay `/terminos` y `/soporte`.
- **Instrucciones de eliminación de datos / URL de callback:** **sin comprobar si existen**; Meta puede exigirlas.
- **Icono, categoría y dominio de la app** en la configuración básica.
- **Verificación de la empresa** completada antes o a la vez (ver `meta-whatsapp-pendiente.md`).

## 6. Antes de enviar a revisión

- [ ] Probado de punta a punta con el número de prueba (conectar, recordatorio, chat), incluido el punto 3 de §0.
- [ ] `META_*` en Vercel y el webhook registrado (ver `meta-whatsapp-pendiente.md`).
- [ ] Vídeo sin datos reales ni secretos; permisos pedidos = permisos enseñados.
- [ ] Revisión del texto legal de privacidad por quien corresponda (no la he revisado).
