# Despliegue — variables de entorno e integraciones

Notas prácticas de configuración en producción (Vercel). No es un inventario
exhaustivo de env; recoge lo que suele fallar al conectar integraciones.

## ⚠️ Regla de oro: `NEXT_PUBLIC_*` se incrusta en el build

Las variables que empiezan por `NEXT_PUBLIC_` se **inyectan en tiempo de build**
de Next.js. Si añades o cambias una en Vercel, **no tiene efecto hasta que
redespliegues** (push o "Redeploy"). Las que no llevan `NEXT_PUBLIC_` (claves de
servidor) sí se leen en runtime.

## Stripe — cobros a socias (Connect)

Los estudios cobran en **su propia** cuenta de Stripe vía Connect (OAuth de
cuentas Standard, `scope=read_write`). Para que aparezca el botón
**Configuración → Integraciones → Conectar con Stripe** y el flujo funcione:

| Variable | Dónde se usa | Valor |
|---|---|---|
| `STRIPE_SECRET_KEY` | servidor: checkout, cobros, callback | `sk_live_…` (clave secreta de la plataforma) |
| `NEXT_PUBLIC_STRIPE_CONNECT_CLIENT_ID` | cliente: construye la URL OAuth de Connect | `ca_…` (client ID de Connect) |
| `STRIPE_WEBHOOK_SECRET` | webhook de la plataforma | `whsec_…` |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | webhook de cuentas conectadas | `whsec_…` |

### Pasos para habilitar "Conectar con Stripe"

1. **Activa Connect** en el Stripe Dashboard.
2. En **Connect → Settings → OAuth / Integración**, copia el **`client_id`**
   (`ca_…`; hay uno de live y otro de test — usa el de live en producción).
3. En esa misma pantalla, añade a los **redirect URIs** autorizados:
   `https://www.tentare.app/api/stripe/connect/callback`
   (si no está en la lista, Stripe rechaza el OAuth).
4. En Vercel añade `NEXT_PUBLIC_STRIPE_CONNECT_CLIENT_ID=ca_…` (Production).
5. **Redeploy** (por la regla de oro de arriba).
6. En la app: *Conectar con Stripe* → completar OAuth → el estudio queda con
   `stripe_account_id` y ya puede cobrar.

Nota: la URL de redirección se calcula desde `NEXT_PUBLIC_APP_URL` y, si no está,
desde `window.location.origin` (en prod → `https://www.tentare.app`). No es
imprescindible para Connect, pero conviene fijar `NEXT_PUBLIC_APP_URL`.

### Suscripción del SaaS (la plataforma cobra al estudio)

Flujo aparte (`/suscripcion`), con la clave de plataforma y estos precios:
`STRIPE_PRICE_BASE`, `STRIPE_PRICE_ESTUDIO`, `STRIPE_PRICE_CADENA` (`price_…`).

**Oferta de fin de año** (`STRIPE_CUPON_FIN_DE_ANO`, `lib/billing/oferta-fin-de-ano.ts`): cupón de la cuenta de la
plataforma con 15 % (el `porcentaje` de ese fichero), duración *para siempre* y limitado a los productos de los tres planes (los complementos no llevan
descuento), **sin fecha de caducidad ni límite de usos**. La variable y el despliegue van juntos: sin ella no sale el anuncio
ni se aplica nada, y el 7-ene-2027 a las 00:00 (Madrid) deja de anunciarse sola. ⚠️ Después de esa fecha NO se quita la
variable ni se borra el cupón: quien abrió su cuenta durante la oferta la conserva para cuando empiece a pagar.

## Google Calendar — sincronización de clases

Una sola app OAuth de Google para toda la plataforma. Para que aparezca el botón
**Configuración → Integraciones → Conectar con Google** y funcione la sincronización:

| Variable | Dónde se usa | Valor |
|---|---|---|
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | cliente: construye la URL OAuth | `…apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | servidor: intercambia el code por tokens | secreto de la app OAuth |
| `NEXT_PUBLIC_APP_URL` | calcula el redirect URI | `https://www.tentare.app` |

### Pasos para habilitar "Conectar con Google"

1. En **Google Cloud Console** → crea (o usa) un proyecto → **APIs & Services**.
2. Habilita la **Google Calendar API**.
3. **OAuth consent screen**: tipo External, añade los scopes
   `.../auth/calendar.events` y `.../auth/userinfo.email`. En producción, publica
   la app (o añade a los estudios como test users mientras esté en "Testing").
4. **Credentials → Create credentials → OAuth client ID → Web application**.
5. En **Authorized redirect URIs** añade **exactamente**:
   `https://www.tentare.app/api/integrations/google-calendar/callback`
6. Copia el **Client ID** y el **Client secret**.
7. En Vercel añade `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (Production) y `GOOGLE_CLIENT_SECRET`
   (Production). **Redeploy** (el Client ID es `NEXT_PUBLIC_*` → regla de oro).
8. En la app: *Conectar con Google* → OAuth → el estudio queda con
   `google_calendar_email` y aparece **Sincronizar ahora**.

## Klaviyo — sincronización de marketing (paso 7 del Marketing Hub)

Una sola app OAuth de Klaviyo para toda la plataforma, mismo patrón que
Google Calendar. ⚠️ **Sin verificar contra la Klaviyo real** — ver
`docs/marketing-integrations-arquitectura.md` §6. Para que aparezca el botón
**Configuración → Integraciones → Conectar con Klaviyo**:

| Variable | Dónde se usa | Valor |
|---|---|---|
| `NEXT_PUBLIC_KLAVIYO_CLIENT_ID` | cliente: construye la URL OAuth; servidor: intercambia el code | client_id de la app OAuth |
| `KLAVIYO_CLIENT_SECRET` | servidor: intercambia el code por tokens | secreto de la app OAuth |
| `NEXT_PUBLIC_APP_URL` | calcula el redirect URI | `https://www.tentare.app` |
| `OAUTH_STATE_SECRET` | firma el `state` (y el `code_verifier` de PKCE) | ya debe estar configurada (Google/Zoom la comparten) |

### Pasos para habilitar "Conectar con Klaviyo"

1. En **developers.klaviyo.com** → crea una cuenta de developer y una **app OAuth**.
2. En **Redirect URIs** añade **exactamente**:
   `https://www.tentare.app/api/integrations/klaviyo/callback`
3. Scopes a activar en la app: `accounts:read`, `lists:write`, `profiles:write`,
   `subscriptions:write`.
4. Copia el **Client ID** y el **Client secret**.
5. En Vercel añade `NEXT_PUBLIC_KLAVIYO_CLIENT_ID` (Production) y
   `KLAVIYO_CLIENT_SECRET` (Production). **Redeploy** (el Client ID es
   `NEXT_PUBLIC_*` → regla de oro).
6. **Probar en un estudio de pruebas primero**: conectar → Sincronizar ahora
   con un puñado de socias de prueba con consentimiento de marketing dado →
   verificar en el dashboard de Klaviyo que llegaron a la lista "Tentare —
   Marketing" con `subscriptions.email.marketing.consent = SUBSCRIBED`.

## Mailchimp — sincronización de marketing (paso 8 del Marketing Hub)

**Sin OAuth, ni variables de entorno de plataforma.** A diferencia de
Klaviyo (paso 7), Mailchimp no ofrece registro de app OAuth self-service
para terceros (solo vía su programa de partners, proceso manual con ellos)
— decisión explícita del usuario, 2026-08-20. Cada estudio pega su propia
**clave API de Mailchimp** (BYO account: la propietaria gestiona/paga su
propio plan, Tentare no crea cuentas ni paga nada) directamente en
**Configuración → Integraciones → Mailchimp**, mismo patrón que Kisi/
WhatsApp Business — sin ningún paso de despliegue ni variable nueva.

La propietaria necesita, de su propia cuenta de Mailchimp:
1. **Clave API** (perfil → Extras → Claves API → "Crear una clave API").
2. **Prefijo de servidor** (la cola de esa clave, tras el guion — p.ej.
   `us6` — o la parte inicial de la URL de su panel).
3. **ID de audiencia** (Audiencia → All contacts → Settings → Audience name
   and defaults).

**Probar en un estudio de pruebas primero**: conectar con una clave real →
"Probar conexión" → "Sincronizar ahora" con un puñado de socias de prueba
con consentimiento de marketing dado → verificar en el panel de Mailchimp
que llegaron a esa audiencia.

## Agregadores (ClassPass, Urban Sports Club, Wellhub)

Cómo está montado cada uno, sus variables de entorno y qué falta para encenderlo:
`docs/integraciones/` (`classpass.md`, `urban-sports-club.md`, `wellhub.md`).
Mientras no haya credenciales de partner, el estudio las enciende en
Configuración → Conexiones y recepción apunta las ventas en la clase.

## Integraciones de plataforma (WhatsApp, PayPal, Zoom, Kisi)

Secretos por **ENV del operador** (una app por plataforma, como Stripe/Google).
El estudio las **Activa/Desactiva** en Configuración → Integraciones; el botón
**Probar conexión** valida las credenciales. Mientras falte la ENV, la tarjeta
muestra "Falta configurar en el servidor". El cliente/lib está listo
(`lib/whatsapp.ts`, `lib/paypal.ts`, `lib/zoom.ts`, `lib/kisi.ts`); el cableado
profundo (PayPal en el checkout de socias, Zoom por clase online, WhatsApp como
canal de automatizaciones) es un paso posterior.

| Integración | Variables (servidor) | Dónde obtenerlas |
|---|---|---|
| **WhatsApp** | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` (opc. `WHATSAPP_API_VERSION`) | Meta for Developers → WhatsApp Cloud API (token permanente + phone number id) |
| **PayPal** | `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` (opc. `PAYPAL_ENV=live`) | developer.paypal.com → My Apps & Credentials |
| **Zoom** | `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET` | Zoom Marketplace → app **Server-to-Server OAuth** |
| **Kisi** | `KISI_API_KEY` | Kisi dashboard → API keys |

Todas son claves de **servidor** (sin `NEXT_PUBLIC_`), así que se leen en runtime
(no hace falta redeploy para que surtan efecto, salvo que Vercel cachee).

## Otras integraciones / jobs

- **Supabase**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY` (esta última, solo servidor).
- **Emails (Resend)**: `RESEND_API_KEY` y `RESEND_FROM` (`Tentare <hola@tentare.es>`
  con dominio verificado; sin verificar, cae al sandbox `onboarding@resend.dev`).
- **Rebotes de correo (Resend → Tentare)**: `RESEND_WEBHOOK_SECRET`.
  ⚠️ Sin esta variable, `/api/webhooks/resend` responde **503 a todo** (fail-closed:
  sin secreto no hay forma de saber si el aviso viene de Resend) y Tentare vuelve a
  no enterarse de ningún rebote — que es el estado en el que estuvo hasta el
  11-sep-2026. Se saca al dar de alta el webhook en Resend → **Webhooks** →
  `https://<dominio>/api/webhooks/resend`, suscrito a `email.bounced`,
  `email.complained`, `email.suppressed` y `email.delivered` (los cuatro: los tres
  primeros marcan el buzón como roto y el último lo desmarca cuando vuelve a
  funcionar). Por qué importa: `resend.emails.send()` devuelve 200 cuando ACEPTA la
  petición, no cuando entrega — un correo aceptado puede rebotar dos segundos
  después, o estar en la lista de supresión de la cuenta y no salir nunca, y las dos
  cosas se veían en el panel como «enviado».
- **Crons** (`vercel.json`): protegidos con `CRON_SECRET` (header
  `Authorization: Bearer <CRON_SECRET>`). Incluye el semanal de riesgo de
  concentración por instructor (`/api/cron/dependency-risk`).
- **Reproceso Stripe Connect**: Vercel llama `GET /api/stripe/webhook` cada
  15 minutos, solo en production deployments. Vercel Cron se autentica con
  `CRON_SECRET`; los disparadores internos existentes siguen autenticados con
  `SUPABASE_CRON_SECRET`. Son secretos independientes para no rotar ni romper
  otras tareas programadas. Si falta el secreto correspondiente, la ruta falla
  cerrado y envía un evento de error a Sentry. El handler emite otro evento
  agrupable cuando un reproceso falla; el
  proyecto debe tener una regla de alertas para `tipo:reproceso-webhook-fallido`
  y `tipo:reproceso-webhook-config`.
- **Google Calendar**: `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (+ secreto de servidor).
- **OAuth state**: `OAUTH_STATE_SECRET` (firma el `state` de los OAuth).
