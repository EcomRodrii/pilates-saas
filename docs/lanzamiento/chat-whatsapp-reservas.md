# Reservar y cancelar por WhatsApp — kit de lanzamiento para estudios

> 🛑 **NO PUBLICAR NI ENVIAR NADA DE ESTE KIT TODAVÍA (2-dic-2026).** Hoy ningún estudio puede conectar su WhatsApp Business a
> Tentare: 0 filas `WHATSAPP` en `integraciones` en producción, no existen en Vercel las variables `META_APP_ID`,
> `META_APP_SECRET`, `META_CONFIG_ID` ni `META_WEBHOOK_VERIFY_TOKEN`, y sigue pendiente la **revisión de la app** de Meta (la verificación de la empresa ya está hecha) (`META_SETUP.md` §4-5). «Actívalo en 2 minutos» es FALSO mientras eso no esté. El chat de
> `lib/whatsapp-chat/` es código listo pero sin ningún sitio donde pueda funcionar.

Estado a 2-dic-2026. **Borradores: nada de esto se ha enviado ni publicado.** El copy público (post, web) lo aprueba el
fundador antes de salir. Sin datos personales: los nombres de los ejemplos son inventados.

Código: `lib/whatsapp-chat/` (diálogo y servidor), `app/api/webhooks/whatsapp/route.ts` (entrada), casilla en
Configuración → Cómo me comunico → WhatsApp (`chatReservas`).

---

## 1. Qué hace (y qué no), para no prometer de más

La alumna escribe al WhatsApp del estudio y Tentare le contesta con botones:

| Ella | Tentare |
|---|---|
| «Hola, no voy a poder ir a mi clase de mañana» (o «cancelar») | Lista sus próximas clases → «¿Confirmas la cancelación?» → **Sí, cancelar / No, mantenerla** → «Listo, cancelamos tu clase» |
| «Quiero reservar» | Lista de las clases de los próximos 7 días → ella elige → «Hecho, te hemos apuntado» (o «completa: te hemos puesto en la lista de espera») |
| Cualquier otra cosa | Menú con **Reservar una clase / Cancelar mi clase** |

Lo que pasa por debajo es lo mismo que en la app: aforo, bono, ventana de cancelación, penalización, lista de espera y
avisos al estudio. Si cancela tarde, el chat se lo dice con la verdad («la sesión no se devuelve a tu bono»).

**Límites reales (decirlos, no esconderlos):**
- Solo en estudios con **su propio número de WhatsApp Business conectado a Tentare** (API de Meta). Sin eso, no hay chat.
- Reconoce a la alumna por su **número de teléfono** de la ficha. Si el número está en dos fichas, o no está, no toca nada y la
  manda a la app.
- **No cobra ni vende.** Si le falta un bono o plan, le da el enlace a su app.
- Con la página de reservas oculta, o el estudio suspendido, o preguntas del alta sin contestar: no reserva por aquí (igual que la app).
- Solo contesta dentro de las 24 h desde que ella escribe (es una respuesta, no un envío masivo).
- No es una bandeja de mensajes: no guarda conversaciones. Lo que no es texto ni botón (audios, fotos) se ignora.
- ❌ No decir «100 % automático», «sin intervención» ni nombrar sustituciones/«baja cubierta» (orden del fundador, 25-oct).

---

## 2. Configuración (lo que hace el estudio) — 5 pasos

1. **Tener WhatsApp Business conectado** en Configuración → Cómo me comunico → WhatsApp (token permanente + ID del número).
   Ese número **no puede seguir abierto a la vez en la app de WhatsApp Business del móvil**: a partir de aquí las alumnas hablan con Tentare.
2. **Meta → WhatsApp → Configuración → Webhooks**: URL `https://www.tentare.app/api/webhooks/whatsapp`, campo **`messages`** suscrito
   (el de estados ya lo usa el recordatorio).
3. Marcar la casilla **«Que mis alumnas reserven y cancelen escribiendo a este número»** y Guardar.
4. Comprobar que las alumnas tienen su **móvil en la ficha** (sin él no se las reconoce).
5. **Prueba de 2 minutos**: escribir desde el móvil de una alumna de prueba «cancelar» y ver llegar el menú.

Interruptor: apagado de serie. El número del estudio puede ser también por donde le escribe la gente para otras cosas, y
contestarles con un menú sin que lo haya querido sería peor que no contestar.

---

## 3. Diseño del post (carrusel de 7 láminas, 1080×1350)

Estética de la marca Tentare (`brand/`): fondo claro cálido, titular grande ligero con **una palabra en negrita de color**,
móvil con captura de WhatsApp, flecha punteada que guía el ojo. Es la forma que funciona en el post de la competencia (lo que
enseña es el resultado, no la función); la maqueta es nuestra.

| # | Titular | Contenido visual |
|---|---|---|
| 1 | **Reserva y cancela** sin salir de WhatsApp | Portada: móvil con el chat y el logo del estudio |
| 2 | Cada alumna tiene **su ritmo** | Dos burbujas: «Quiero reservar una clase para esta semana» → «Estas son las próximas clases. ¿A cuál te apuntas?» |
| 3 | Así empieza **el chat** | Captura: «No voy a poder ir a mi clase de mañana» → menú con botones |
| 4 | Mira el siguiente **paso** | Captura: lista de clases → «Cancelar mi clase» |
| 5 | Confirma en **un toque** | Captura: «¿Confirmas la cancelación?» Sí, cancelar / No, mantenerla |
| 6 | Así se ve **el resultado** | Captura: «Listo, cancelamos tu clase» + recuadro del aviso al estudio |
| 7 | **Actívalo** en 2 minutos | 3 pasos + botón «Pide la demo» |

**Hechas (maquetadas, no capturas reales):** `docs/lanzamiento/post-chat-whatsapp/01…07.png` (1080×1350) y su `.html` editable,
con datos inventados («Estudio Aurora», «María»). Los textos del chat son los reales del producto (`lib/whatsapp-chat/dialogo.ts`).
Pendiente: cambiarlas por capturas reales cuando el chat corra contra un número de pruebas de Meta, y revisar la tipografía
(la maqueta usa la del sistema, no Schibsted Grotesk).

### Caption del post (borrador)
> Tus alumnas ya escriben por WhatsApp. Ahora pueden **reservar y cancelar** ahí mismo, con botones, sin abrir la app.
> Tú sigues viendo la plaza liberada y la lista de espera en el panel, como siempre.
> Solo para estudios con su número de WhatsApp Business conectado. Actívalo en 2 minutos desde Configuración. 💜
> Pide la demo 👇

Hashtags: `#pilates #estudiodepilates #softwarepilates #gestionestudio #whatsappbusiness` (máx. 5).

---

## 4. Mensaje de WhatsApp para estudios (borrador — NO enviar sin el sí del fundador)

Solo a estudios que **ya son clientes** (un mensaje en frío a un estudio que no nos conoce es otra cosa: ver la nota de
«correo en frío» en la memoria del proyecto).

**Versión corta**
> Hola {nombre} 👋 Soy Marcos, de Tentare. Hemos sacado algo que te va a gustar: tus alumnas pueden **reservar y cancelar
> clases escribiendo a tu WhatsApp**, con botones, sin abrir la app. Si ya tienes tu número de WhatsApp Business conectado,
> se activa en 2 minutos desde Configuración. ¿Te lo activo yo contigo ahora y lo pruebas?

**Versión con aviso de lo que necesita**
> Hola {nombre}, novedad en Tentare 🙌 Reservar y cancelar por WhatsApp. Necesitas tener conectado tu número de WhatsApp
> Business (si no lo tienes, te ayudo a conectarlo). Una vez activo, cuando una alumna escriba «cancelar» le sale su lista
> de clases y se cancela con un toque; tú ves la plaza libre al momento. Dime y lo dejamos funcionando esta semana.

**Respuestas listas**
- «¿Sigo usando mi móvil con WhatsApp?» → Ese número pasa a atenderlo Tentare; para hablar tú con una alumna se usa otro, o la bandeja de Mensajes.
- «¿Y si no la reconoce?» → Le dice que entre en su app; mira que su móvil esté en la ficha.
- «¿Cobra?» → No. Para comprar un bono la manda a su app.

---

## 5. Formulario de interés (para la web / el post) — campos

Nombre del estudio · Tu nombre · WhatsApp de contacto · ¿Tienes ya WhatsApp Business conectado? (Sí / No / No sé) · ¿Cuántas
alumnas activas? · Consentimiento para contactarte sobre esto (casilla, no premarcada) + enlace a privacidad. Con captcha de
servidor (`verificarCaptcha()`), como el resto de formularios públicos. **No construido**: es la especificación.

---

## 6. Plan de envíos y activaciones

1. **Piloto con un número de prueba de Meta** y el estudio de pruebas (no tocar Pilates Boutique mientras Apple revisa la app).
2. Arreglar lo que salga en el piloto; sacar las capturas del post.
3. Aviso a **estudios clientes con WhatsApp ya conectado** (mensaje de la sección 4, uno a uno).
4. Post en Instagram (sección 3) con la demo; ficha en `/ayuda` (producto, se actualiza sin pedir permiso).
5. **Web comercial: solo propuesta.** Ninguna página de `funcionalidades`/`precios`/`comparativa` dice hoy esto; añadirlo es decisión del fundador.

## 7. Qué NO se ha probado

- Contra la API real de Meta (envío de botones y listas, formato exacto de los `reply`): hay tests del diálogo, no de punta a punta.
- La consulta de reservar contra un estudio con datos reales (aforo, bonos, listas de espera).
- La identificación por teléfono con formatos raros (fijos, números extranjeros, `+` y espacios mezclados).
- El coste con muchas alumnas: busca por teléfono recorriendo las fichas del estudio (hasta 5.000); si pesa, columna normalizada con índice.
