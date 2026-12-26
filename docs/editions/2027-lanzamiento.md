# Tentare Editions 2027 — kit de lanzamiento

Material preparado, **nada enviado ni publicado**. Todo se usa después del 1-ene-2027 a las 0:00 y con la edición aprobada
(`PUBLICAR.md`); antes, los enlaces dan 404.

Edición: `https://tentare.app/editions/2027` · Índice: `#indice` · Correcciones: `#correcciones`.

## 1. Cinco historias

Son historias **de producto**, comprobadas una a una (`2027-verificacion.md`). Lucía y el Estudio Alma son inventados y así se
dice en la página. **No son testimonios**: para contar el caso de un estudio real hace falta su permiso por escrito.

### 1 · Te descubre

- **Texto**: «Reformer en Madrid. Yoga en Valencia. Tus próximos clientes ya buscan así: por ciudad y por disciplina, en
  tentare.app/estudios, sin cuenta y sin descargar nada. Comprueba que tu estudio sale.»
- **Enlace**: `/editions/2027#estudios-por-ciudad-y-disciplina`
- **Captura**: `web-estudios-reformer` (hay otras tres: mat, yoga y barre)
- **Qué tiene que hacer el estudio**: dirección, equipo y clases por delante. Puede quitarse cuando quiera.
- **No digas**: que garantiza clientes, ni que «sales en Google» (depende de la actividad de cada ficha).

### 2 · Reserva y sabe llegar

- **Texto**: «Antes de confirmar, tu cliente ve dónde está tu sala y cómo llegar. Después le llega el correo con la hora, la
  dirección y el plazo para cancelar. Una duda menos en tu WhatsApp.»
- **Enlace**: `/editions/2027#mapa-al-reservar`
- **Capturas**: `web-asegura`, `correo-reserva`
- **Qué tiene que hacer el estudio**: tener escrita la dirección de la sede.
- **No digas**: que se reserva por WhatsApp (está apagado), ni que el mapa sale siempre: en la web aparece en la pantalla donde se
  paga la clase.

### 3 · Se queda

- **Texto**: «Una cuota que reparte dos de Reformer y una de Mat. Un bono que sigue cuando la cuota se agota. Una pausa sin
  perder a nadie. Tus reglas, no las del programa.»
- **Enlace**: `/editions/2027#cuotas-con-tus-reglas`
- **Capturas**: `app-tienda`, `panel-cuota`, `panel-contratadas`
- **Qué tiene que hacer el estudio**: elegir las reglas en cada cuota. De serie no cambia nada de lo que ya tiene.
- **No digas**: «automático» ni «para todos» sin más: el reparto y la clase fija se activan en cada tarifa.

### 4 · Llega

- **Texto**: «Enseña su código, lo lees con tu móvil y su asistencia queda apuntada. Tentare Manager es la web móvil de tu
  equipo, y cada persona ve lo suyo.»
- **Enlace**: `/editions/2027#check-in-con-un-escaneo`
- **Capturas**: `app-qr`, `manager-acceso`, `manager-llegadas`
- **Qué tiene que hacer el estudio**: abrir `admin.tentare.app/manager` en el móvil y dar permiso a la cámara.
- **No digas**: «descarga Tentare Manager» ni «en el App Store». Aún no está.

### 5 · Y tú, a casa

- **Texto**: «Lo que ha entrado, lo que falta por cobrar y lo que pide tu atención, en una pantalla. Y si usas Autopilot, los
  mensajes te esperan preparados: tú dices cuáles salen.»
- **Enlace**: `/editions/2027#rendimiento`
- **Capturas**: `panel-rendimiento`, `panel-inicio`, `manager-negocio`
- **Plan**: Resumen y Campañas, en todos. Oportunidades y Autopilot, en Estudio y Cadena, o como complemento de Founding Studio.
- **No digas**: que Autopilot escribe solo de serie. Empieza en pausa y pide permiso.

## 2. Dónde contarlo (cuando tú lo decidas)

| Canal | Pieza | Quién la envía |
|---|---|---|
| Tarjeta de la edición en el Inicio del panel | Ya existe el hueco: hoy enseña Invierno 26 | Cambio de código, en otro PR después del 1-ene |
| Changelog del panel | Una entrada que enlace la edición | El fundador, desde `/interno/actualizaciones` |
| Instagram | Una historia por escena, con su captura vertical | El fundador |
| Correo a propietarios | Resumen con las cinco historias | Solo a estudios clientes que reciben novedades. Sin preparar envío |

## 3. Vídeo de 60–75 s (guion; sin grabar)

La página funciona sin él. Si se graba: sin reproducción automática, con póster, subtítulos y el texto en la página.

| Tiempo | Imagen | Rótulo |
|---|---|---|
| 0–6 s | La pared con el título; el hilo la subraya y se enchufa al móvil | Conecta a tu cliente |
| 6–18 s | 08:10. Busca Reformer en su ciudad y abre tu estudio | Te descubre |
| 18–30 s | 08:12. Elige la clase, ve el mapa y recibe el correo | Reserva |
| 30–42 s | 08:14. La tienda; en el panel aparece lo contratado | Se queda |
| 42–54 s | 18:52. Enseña el código; Manager lo lee en verde | Llega |
| 54–66 s | 21:05. Lo de hoy, en el móvil, y las luces se apagan | Y tú, a casa |
| 66–72 s | El sello de la edición | tentare.app/editions/2027 |

Se graba con los mismos datos inventados de las capturas; nunca con un estudio real.

## 4. Demo de cinco minutos

1. `tentare.app/estudios` → elige ciudad y disciplina.
2. La página de reservas de un estudio de prueba → elige clase → el mapa.
3. La app → tienda → código QR.
4. `admin.tentare.app/manager` → lee el código → asistencia apuntada.
5. El panel → Membresías contratadas → Rendimiento.

Con un estudio de prueba, nunca con el de un cliente. Para quien no puede verlo contigo: `tentare.app/demo`.

## 5. Medir si se usa

Lo que cuenta es que un estudio **use** la novedad, no las visitas. Foto de partida el 31-dic y lectura a los 14 y 45 días.

| Pregunta | Señal | ¿Se mide hoy? |
|---|---|---|
| ¿La edición trae altas? | `landing_click_alta` con `pagina: /editions/2027` y `alta_estudio_iniciada` con esa procedencia (PostHog) | Sí, desde este PR |
| ¿Se pasa lista con el código? | `asistencia_marcada`: `via: qr` frente a `lista` | Sí, lo que marca el instructor |
| ¿Trae clientes nuevos? | Rendimiento → Campañas y atribución; altas por origen | Sí, por estudio |
| ¿Se estrenan las cuotas con reglas? | Tarifas con límite, reparto o clase fija encendidos | En la base; falta la consulta en `/interno` |
| ¿Se usa Manager? | Personas del equipo que lo abren cada semana | No |
| ¿El buscador trae reservas? | Reservas que empiezan en `/estudios` | No: el paso a reservar no lleva origen |
| ¿Qué novedad se abre más? | Clic en «Abrir en tu panel» o «Leer la guía» | No |

Las tres últimas necesitan un evento nuevo. No se han añadido: es una decisión aparte, y ninguna llevaría datos personales.

**Umbral para insistir**: si a los 45 días menos de 1 de cada 5 estudios activos ha usado una novedad de las cinco
historias, se revisa cómo se descubre en el panel antes de contarla más veces. El 20 % es una propuesta, no un dato.

## 6. Comunidad privada de propietarios (solo propuesta)

No se ha construido nada, y no hace falta construir una plataforma para probarlo.

- **Qué**: un grupo pequeño de propietarios que ya usan Tentare, con tres cosas: ideas, preguntas y un encuentro al mes.
- **Prueba de 60 días**: 15–20 estudios invitados a mano, en una herramienta que ya usen, y un encuentro en vídeo al mes
  de 45 minutos con un tema concreto («cómo reparto mis cuotas»).
- **Lo que sale**: cada idea recibe respuesta (se hace, no se hace, más adelante) y las que salen se citan en la siguiente edición.
- **Se sigue si**: al menos la mitad participa dos veces y salen tres ideas que se construyen.
- **Antes de empezar**: normas breves, consentimiento para aparecer en el grupo y nada de datos de clientes finales.
- **Riesgo**: que se convierta en soporte. Las incidencias van al soporte de siempre.
