# Qué falta en Meta para que un estudio pueda conectar su WhatsApp a Tentare

Estado a 2-dic-2026. Sale de `META_SETUP.md` (guía de Meta, septiembre) y de lo comprobado en producción hoy. Solo hechos:
donde algo no consta, se dice «sin verificar». Sin secretos en este fichero.

## Dónde estamos

| Pieza | Estado |
|---|---|
| App de Meta «Tentare» (Independent Tech Provider, caso de uso WhatsApp) | ✅ creada |
| Configuración de registro insertado, caducidad «Nunca» | ✅ creada |
| Dominio del SDK `https://www.tentare.app` | ✅ autorizado |
| **Modo de la app** | ❌ **Sin publicar (desarrollo)**: solo funciona para administradores y testers de la app |
| **Verificación de la empresa** | ✅ **«Tentare · Verificado»** (comprobado en el panel de Meta el 2-dic; la versión anterior de este fichero la daba por pendiente: estaba desfasada) |
| **Revisión de la app** (permisos avanzados + vídeos) | ❌ pendiente: solicitud creada y **sin enviar**; ajustes básicos rellenados el 2-dic, falta el icono de 1024×1024 y los dos vídeos de `meta-app-review-guion.md`. `whatsapp_business_management` y `whatsapp_business_messaging` están «Listo para prueba» con **0 llamadas a la API**: Meta pide llamadas de prueba antes de dejar enviar a revisión |
| Número de prueba de Meta | ✅ existe (+1 555 672 6786). **Sin destinatarios dados de alta** y sin token generado |
| Variables de Meta en Vercel (producción) | `META_APP_SECRET` y `META_WEBHOOK_VERIFY_TOKEN` ✅ puestas el 2-dic y aplicadas (el webhook contesta 403 sin firma). Faltan `META_APP_ID` y las dos `NEXT_PUBLIC_*`: se ponen cuando la app esté Live, o el botón «Conectar WhatsApp» sale a todos y da error |
| Webhook registrado en Meta | ❌ sin comprobar; necesita `META_WEBHOOK_VERIFY_TOKEN` puesta antes |
| Estudios con WhatsApp conectado | ❌ **0** |

## Pasos, en orden

### A. Lo que solo puedes hacer tú (administrador del portfolio «Tentare» en Meta)
1. ~~Verificación de la empresa~~ **Hecha.**
2. **Revisión de la app** (App Review) con acceso avanzado a `whatsapp_business_management`, `whatsapp_business_messaging` y
   `business_management`. Meta pide caso de uso, justificación y **vídeo** que enseñe la app enviando mensajes y gestionando
   plantillas. *Yo puedo preparar el guion del vídeo y los textos de justificación para que solo tengas que grabar.*
3. **Pasar la app a modo Live** cuando 1 y 2 estén aprobadas.
4. Copiar el **App Secret** (Configuración → Información básica) y pasárselo a Vercel **tú**, sin pegarlo en el chat ni en el repo.

### B. Vercel, producción (proyecto `pilates-saas`)
Cuatro variables (el doc explica por qué son cuatro y no dos):
`META_APP_ID`, `NEXT_PUBLIC_META_APP_ID` (mismo valor), `NEXT_PUBLIC_META_CONFIG_ID`, `META_APP_SECRET` (secreta) y
`META_WEBHOOK_VERIFY_TOKEN` (la inventas tú, secreta). Los dos IDs públicos constan en `META_SETUP.md` §7.bis.
⚠️ Las `NEXT_PUBLIC_*` entran en el **build**: hace falta un merge que toque código para que se apliquen (un redeploy del mismo
commit se cancela por el `ignoreCommand`).

### C. Webhook en Meta (después de B, por el huevo-gallina)
URL **`https://www.tentare.app/api/webhooks/whatsapp`** (con `www`; `META_SETUP.md` §6 dice sin `www` y está desfasado),
Verify Token = `META_WEBHOOK_VERIFY_TOKEN`, campo **`messages`** suscrito. Por cada estudio, Tentare suscribe además su WABA por API
(`subscribed_apps`): ya es código.

### D. Prueba antes de abrirlo (app en desarrollo, sin esperar a A.1-3)
Añadir una cuenta de prueba como **tester** de la app y usar el **número de prueba de Meta** (envía a un máximo de cinco
destinatarios dados de alta). Recorrido: conectar → guardar → enviar un recordatorio → ver llegar el estado al webhook →
**probar el chat de reservas** (`lib/whatsapp-chat/`, hoy sin probar contra Meta). Esto se puede hacer ya, sin la verificación.

### E. Lo que hace cada estudio al conectar
- Pulsar «Conectar con Meta» (con B hecho) y completar el popup.
- **Método de pago** en su WhatsApp Manager (Tentare no puede hacerlo por ella).
- Registro del número con PIN de 6 dígitos: lo hace el código; la pantalla debe contemplar que falle o quede pendiente.
- Crear sus plantillas (`recordatorio_clase`, `hueco_disponible`, `sustitucion_urgente`) en **su** WhatsApp Manager. ⚠️ Sin verificar
  si una plantilla aprobada se hereda entre WABA: se ve con el primer estudio piloto.
- Su número **no puede seguir abierto a la vez en la app de WhatsApp Business del móvil**.

### F. Solo entonces
Casilla «reservar y cancelar por WhatsApp», y el kit (`chat-whatsapp-reservas.md`): post, mensaje a estudios y formulario.

## Riesgo a vigilar
`META_SETUP.md` §5 dice que, sin verificación completa, la incorporación podría estar limitada a unos pocos estudios por semana
para toda la plataforma. La cifra concreta **no está verificada**: confírmala en el dashboard antes de planificar el reparto.
