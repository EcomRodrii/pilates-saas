# Tentare Alumna — referencia en vídeo y plan en 5 fases

15-dic-2026. Fuente: grabación de 5:01 de la app de referencia (Momence), 771 fotogramas, 381 pantallas distintas revisadas.

**Regla de fidelidad:** se reproducen estructura, medidas, componentes, movimiento y flujos. Marca, logo, textos, fotos e ilustraciones son de Tentare y de cada estudio.

**Límites de la medición:** las medidas salen de una grabación comprimida (±2 pt) y los colores son aproximados. La familia tipográfica parece Inter. Las animaciones se han visto a 4 fotogramas por segundo: se sabe qué se mueve y cómo, no la curva ni la duración exactas.

## 1. Pantallas, en el orden del vídeo

| # | Pantalla | Composición y comportamiento |
|---|---|---|
| 1 | Portada | Degradado a sangre, logotipo blanco y lema centrados en el tercio alto, dos botones abajo (claro «Registrarse», morado «Iniciar sesión»). |
| 2 | Registro en 5 pasos | Atrás en círculo blanco con sombra, 5 segmentos de progreso, título centrado, subtítulo, campo, botón fijo abajo que sube con el teclado. Email + casilla de privacidad → código de 5 casillas + «Reenviar» → nombre y apellidos → teléfono con prefijo → contraseña doble. |
| 3 | Estados del registro | Botón deshabilitado en morado claro; cargando dentro del botón; error con borde rojo y frase bajo el campo; pantalla «Un momento…» con anillo al crear la cuenta. |
| 4 | Permiso de ubicación | Miniatura de mapa con pines, título, explicación, «Permitir» y «Más tarde». Luego el diálogo del sistema. |
| 5 | Elegir estudios cercanos | Buscador, lista de tarjetas (logo redondo, nombre, dirección, distancia, marcador). Contador de elegidos «+3» junto a «Continuar». |
| 6 | Inicio | Carrusel de logos de estudios con «Ver todo»; aviso para activar notificaciones (cerrable); «Próximamente para ti»; vídeos favoritos; «Reservas anteriores» con tarjeta degradada y contador; botón «Reservar ahora». Tirar para recargar. |
| 7 | Hojas inferiores | «Ver todo» (estudios con visitas, créditos, eventos), elegir estudio antes de reservar, reservas anteriores. Asa, botón cerrar circular, fondo oscurecido, altura según contenido. |
| 8 | Feed | Carrusel de estudios y publicaciones: autor, imagen grande redondeada, fecha en mayúsculas pequeñas, título, extracto, me gusta y comentarios, separador. |
| 9 | Publicación | Imagen, texto con formato, adjunto PDF con visor propio y botón para abrir fuera. Menú ⋮: ir al perfil, denunciar contenido, denunciar usuario, bloquear. |
| 10 | Comentarios | Burbujas grises con nombre en morado, fecha, «Responder», caja de texto fija y botón enviar. |
| 11 | Bandeja de entrada | Buscador y una conversación por estudio («Aún no hay mensajes»); hilo con menú ⋮ y caja fija. |
| 12 | Cuenta | Tarjeta con foto, nombre, visitas, saldo y créditos; grupos Cuenta, Configuración, Recomienda y gana; «Cerrar sesión». |
| 13 | Cuenta: interiores | Información personal (foto, campos, guardar deshabilitado sin cambios), membresías, métodos de pago (vacío con icono), ajustes (push por tipo, idioma, «visible en los entrenamientos», añadir estudio), recomendados. |
| 14 | Asistencia | Preguntas plegables, versión de la app, «Envíanos un mensaje», eliminar la cuenta (hoja que explica por qué aún no se puede y deja escribir a cada estudio). |
| 15 | Ficha de estudio | Logo, nombre, «Mensaje», botón de información; pestañas con icono: Inicio, Clases, A la carta / Citas, Membresías. Al hacer scroll, cabecera compacta fija. |
| 16 | Horario | Tira de la semana, tarjeta por clase (foto, nombre, hora, duración, profesora, sala), botón con plazas dentro, estado «Cancelada» en rosa; barra inferior «Hoy · N clases · Filtrar». |
| 17 | Filtros | Hoja con filas Ubicaciones, Etiquetas, Personal; subhoja por filtro; «Borrar todo» y «Aplicar filtros». |
| 18 | Ficha de clase | Foto de cabecera, tipo, título, fecha, duración, dirección, mapa de Apple, instructora, estudio, membresías con precio en chips, etiquetas, compartir, «Reservar ahora» fijo. |
| 19 | Vídeos a la carta | Subpestañas Vídeos y Cursos, carruseles por colección con «Ver todo», miniatura con duración y etiqueta «Comprado». |
| 20 | Membresías | Filtros Todo, Ofertas, Suscripciones, Paquetes; tarjeta con nombre, créditos, caducidad o renovación y botón «Comprar por X €». |
| 21 | Reserva | Hoja a pantalla completa: resumen de la clase, acuerdos obligatorios, bonos para ahorrar, método (tarjeta o Apple Pay), «Reservar otra plaza», barra con total y «Continuar». |
| 22 | Acuerdos | Texto completo, firma con el dedo, deshacer y borrar, «Firmar» deshabilitado hasta firmar; vuelve con marca verde. |
| 23 | Pago | Plan elegido, «Reserva automática» con interruptor, método, código promocional, desglose con impuestos, preguntas extra, Apple Pay. |

## 2. Sistema de diseño observado

| Token | Valor |
|---|---|
| Acento | ~`#594cd2` (deshabilitado ~`#c8c5f0`, suave ~`#e4e2fb`) |
| Fondo / tarjeta | `#f1f1f3` / `#ffffff` |
| Texto / secundario | ~`#1d1c24` / ~`#575667` |
| Esqueleto | ~`#cac8d5` con brillo que recorre |
| Peligro / cancelada | texto rojo-rosa sobre ~`#fdecef` |
| Margen lateral | 16 pt; separación entre tarjetas 8–12 pt |
| Radios | botón y campo 8 pt; tarjeta 16 pt; hoja 24 pt arriba; chips píldora |
| Alturas | botón y campo 44–48 pt; fila de lista 44 pt; botón circular 44 pt |
| Tipografía | título de pantalla 20 semibold; sección 17 semibold; cuerpo 15; secundario 13; etiqueta de pestaña 10 |
| Iconos | contorno ~1,5 pt, 20–22 pt, acento en la activa |
| Sombra | casi nula; solo botones circulares flotantes e iconos de estado vacío |

**Movimiento:** pantalla nueva entra desde la derecha y la anterior se desplaza y oscurece; hojas suben desde abajo y se arrastran para cerrar; menú de acciones aparece desenfocado al centro; el contenido sustituye al esqueleto con fundido; las cabeceras se compactan al hacer scroll; la barra de pestañas se oculta en los flujos.

**Patrones que dan la calidad:** cada lista tiene esqueleto con su forma exacta; cada vacío tiene icono, frase y un botón; la acción principal está siempre fija abajo; lo que no se puede pulsar se ve apagado.

## 2 bis. Sistema de diseño ampliado

La definición viva es `app/portal/[slug]/student-tokens.css` (cada valor con su marca). **M** = medido a resolución completa; **E** = estimado.

| Área | Valores | Origen |
|---|---|---|
| Superficies | fondo `#f1f1f3`, tarjeta `#ffffff`, botón gris `#e6e5ea`, divisor `#e6e6e6`, esqueleto `#cac8d5` | M |
| Texto | principal `#222226`, secundario `#4b4a53`, marcador de campo `#83828a` | M (el suavizado del vídeo da ±5) |
| Acento | `#594bd6`; suave `#e4e2fa` con texto `#383271`; progreso pendiente `#a096f7` | M |
| Estados | activa en tab `#59529d`; día elegido: pastilla gris y texto morado; cancelada: texto rojo sobre rosa | M |
| Pulsado, éxito, aviso | tono más oscuro, verde de la marca de acuerdo | E |
| Cristal | botones 44 pt blancos translúcidos con halo; hojas casi opacas; blur 20 px y saturación 1,7 | forma M, blur y opacidad E |
| Tipografía | Inter; 22/20/18 títulos (600), 16 cuerpo, 15 secundario, 13 meta, 11 etiqueta de pestaña | tamaños M (±1), familia e interlineado E |
| Espaciado | 4 · 8 · 12 · 16 · 24 · 32; margen 16, entre tarjetas 16 | M |
| Radios | control 8, tarjeta 16, miniatura 8, hoja 40 (flotante a 6 pt del borde), píldora | M |
| Medidas | botón y campo 44, fila de filtro 64, miniatura 56, logo 64, barra de pestañas 83 con safe area, subrayado de pestaña 50×2, asa 35×5 | M |
| Capas | overlay negro 23 %; cabecera 30, barra 40, hoja 50, avisos 60; sombras solo en botones flotantes | overlay M, resto E |
| Movimiento | pantalla y hoja 300–400 ms; curva tipo iOS `cubic-bezier(.32,.72,0,1)`; pulsado 150 ms | duración M (30 fps), curvas E |
| Gestos | deslizar desde el borde para volver, arrastrar la hoja para cerrar, tirar para recargar | observados |
| Imágenes | logos en círculo con «contener»; foto de clase cuadrada; publicación ~4:3 redondeada; cabecera de clase a sangre ~2:1; vídeo 16:10 | M aproximado |
| Responsive | safe areas arriba y abajo; el botón principal sube con el teclado; la cabecera se compacta al hacer scroll | observado |
| Accesibilidad | áreas de 44 pt; texto ≥4,5:1; la referencia deja el deshabilitado por debajo (se mantiene por fidelidad); sin movimiento ni transparencia si el sistema lo pide | — |

## 3. Lo que Tentare ya tiene

| Referencia | En Tentare | Falta |
|---|---|---|
| Portada | Sí (degradado) | — |
| Registro por pasos | Una pantalla + código | Pasos, progreso, teléfono |
| Elegir estudios | Buscar, seguir | Selección múltiple al registrarse, distancia |
| Inicio global | `/app/inicio` | Reservas anteriores con contador, vídeos favoritos, «Ver todo» en hoja |
| Feed global | Novedades en Inicio y `comunidad` por estudio | Pestaña Feed |
| Bandeja global | `mensajes` por estudio | Pestaña global |
| Cuenta | `/app/cuenta` mínima | Ficha con cifras y los grupos |
| Pestañas del estudio | Inicio, Clases, (On Demand), Bonos, Comunidad | Cabecera compacta, iconos |
| Horario y filtros | `reservar`, `calendario` | Hoja de filtros, barra inferior |
| Ficha de clase | `reservar/[id]` | Mapa, chips de precio, compartir |
| A la carta | `ondemand` | Carruseles y etiqueta de compra |
| Membresías | `bonos`, `comprar` | Filtros y tarjeta única |
| Citas | API `citas` | Verificar pantalla de alumna |
| Acuerdos con firma | `documentos-socio`, `consentimiento-salud` | Verificar firma dentro de la reserva |
| Pago | Stripe, descuentos, Apple Pay a verificar | «Reserva automática» al comprar |

**Lo que Tentare tiene y la referencia no:** plaza fija, lista de espera, recuperaciones, QR de acceso, amigas, invitaciones, objetivos, trayectoria, resumen del mes, reto y ranking, créditos, logros, tarjeta regalo, valoración inicial. Ahí está la ventaja; no se quita nada.

**Cómo se conectan (para que ninguna función quede suelta):** reserva → invitar a una amiga → asistencia (QR) → objetivo y racha → créditos y logro → publicación opcional en el feed → nueva reserva → resumen del mes. Cada función debe tener una entrada en el momento en que sirve y una salida a la siguiente; si el estudio no la activa, no aparece.

## 4. Cinco fases

Cada fase termina con: tests unitarios y E2E en verde, capturas a 390 pt comparadas con la referencia y tu visto bueno. No empieza la siguiente sin eso.

| Fase | Objetivo | Alcance | Criterios de aceptación |
|---|---|---|---|
| **1 · Base visual** | Un solo sistema de diseño | Tokens de §2, botón, campo, tarjeta, fila, chip, hoja inferior, esqueleto, vacío, cabecera, barra de pestañas y transiciones | Ninguna pantalla usa estilos propios; contraste AA; respeta «reducir movimiento» |
| **2 · Entrada y app global** | De abrir la app a tener estudios | Registro por pasos, ubicación, elegir estudios, pestañas Inicio · Feed · Bandeja · Cuenta, buscador dentro de Inicio | Alta completa en simulador; sin ubicación se puede seguir; la app de un solo estudio no enseña otros |
| **3 · Estudio y horario** | La pantalla que más se usa | Cabecera y pestañas, semana, tarjetas con plazas, filtros en hoja, ficha de clase con mapa | Reservar, apuntarse a espera y cancelar funcionan igual que hoy |
| **4 · Reservar y pagar** | Menos pasos para pagar | Hoja de reserva, acuerdos con firma, bonos y suscripciones, desglose, Apple Pay | Revisión independiente de cobros; pruebas en modo test de Stripe; nada de dinero sin idempotencia |
| **5 · Conectar y diferenciar** | Que todo lleve a algo | Ciclo de §3, Cuenta con cifras, avisos, logros y retos enlazados, On Demand | Ninguna entrada a una función apagada; cada vacío tiene una acción; prueba del ciclo completo |

## 5. Decisiones pendientes

1. **Color dentro del estudio:** la referencia usa su morado en todo; Tentare usa hoy el color de cada estudio.
2. **Navegación global:** pasar de Inicio · Buscar · Cuenta a Inicio · Feed · Bandeja · Cuenta.
3. **Encendido:** el diseño nuevo está detrás de `NEXT_PUBLIC_APP_CAPA_GLOBAL`; las fases se construyen ahí.
4. **Mapa:** necesita `NEXT_PUBLIC_MAPKIT_TOKEN`.
