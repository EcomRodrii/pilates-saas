# Referencia Momence ↔ Tentare — inventario del vídeo

Vídeo de referencia: grabación de 5:36 en iPhone 16 Pro (402×874 pt @3×). Cada imagen `*.jpg` de esta carpeta es **izquierda: fotograma del vídeo · derecha: captura de Tentare** con datos ficticios, a 402×874 @3× y zonas seguras de iPhone 16 Pro. Las capturas son de **Chrome de escritorio emulando iPhone**, no de la app ni de un simulador (ver «No verificado»).

> Los fotogramas son material de comparación, no del producto. Si el repositorio no debe alojarlos, basta borrar esta carpeta antes de fusionar.

Estado: ✅ comparado y alineado · 🟡 comparado, con diferencia de estructura documentada · ⛔ sin equivalente en Tentare (no inventado) · ❔ sin comparar.

| t (s) | Pantalla del vídeo | Tentare (equivalente) | Estado | Imagen |
|---|---|---|---|---|
| 0 | Cuenta | `/app/cuenta` | ✅ | `g01-cuenta` |
| 3 | Información personal | `/app/cuenta/datos` | 🟡 foto y apellidos son de la ficha de cada estudio | `g02-info-personal` |
| 4 · 6 · 9 | País, editar email, editar teléfono | no existen: el email no se edita aquí y no hay país | ⛔ | — |
| 13 | Mis membresías (vacío) | `/portal/<slug>/bonos` («Mi plan»: bono, movimientos, recibos) | 🟡 más completa; vive en el portal del estudio, sin la barra global | `g09-mis-bonos` |
| 16 | Métodos de pago | `/portal/<slug>/perfil/pago` | 🟡 pantalla del portal del estudio | `g10-metodos-pago` |
| 20 | Asistencia (FAQ) | `/soporte` (web, se abre fuera) | 🟡 | `g11-asistencia` |
| 26 | Amigos que has recomendado | `/portal/<slug>/amigas` («Tus amigas», solo si el estudio lo activa) | 🟡 estado vacío es una línea de texto, sin tarjeta con icono | `g08-amigas` |
| 30-32 | Bandeja | `/app/bandeja` | ✅ | `g03-bandeja` |
| 35 | Chat | `/portal/<slug>/mensajes/<id>` | ✅ lista · hilo capturado | `e08-mensajes` |
| 37 | Menú del chat (perfil / informe / bloquear) | no existe: el chat es con el estudio | ⛔ | — |
| 44-49 | Feed | `/app/feed` | ✅ | `g04-feed` |
| 52 | Detalle de publicación (likes, comentarios) | tablón del estudio en Comunidad | 🟡 capturado; el tablón es el del estudio | `g13-feed-detalle` |
| 60 | Inicio global | `/app/inicio` | ✅ | `g05-inicio` |
| 65-68 | Inicio del estudio | `/portal/<slug>` | ✅ | `e01-inicio` |
| 70-80 | Clases / Horario | `/portal/<slug>/reservar` | 🟡 sin sub-pestañas Semestres/Entrenamientos/Talleres (no existen); horario rodante desde hoy, no lun-dom | `e02-clases` |
| 90 | A la carta | `/portal/<slug>/ondemand` | ❔ requiere On Demand activo y datos; sin mock | `e04-a-la-carta` |
| 94-109 | Membresías (Todo/Ofertas/Suscripciones/Paquetes) | `/portal/<slug>/comprar` (Bonos: Todo/Cuotas/Bonos y paquetes) | ✅ carruseles y «Ver todo» | `e03-membresias` |
| 110 | Productos | pestaña solo si el estudio vende productos | ❔ | — |
| 113-130 | Tarjetas regalo: lista de importes → Pago | `/portal/<slug>/regalo`: lista de importes → compra pública existente | 🟡 el pago es la página pública del estudio (Stripe), no una hoja; se ve solo si el estudio la vende | `e18-regalo-importes` |
| 131-149 | Hoja «i» + Recomienda y gana | hoja «i» del estudio; no hay programa de recomendación con créditos | ⛔ la parte de créditos | — |
| 150-160 | Búsqueda en el estudio | campo «Buscar en <estudio>» | ❔ la captura con el campo escrito falló | — |
| 160-230 | Reserva: Asistencia, Consentimiento, Método de pago, Traer a otra persona, Descuento, Desglose, Información adicional, Continuar | hoja de reserva: Condiciones, bono/Stripe embebido, «Invita a una amiga» | 🟡 sin Asistencia, Apple Pay, Birthday ni reserva automática de serie | `e13-hoja-reserva` |
| 233-250 | Hojas de filtro | hoja de filtros de Clases | ❔ capturada (`e17-hoja-filtros`), sin comparar: no se extrajo el fotograma | — |
| 250-285 | Detalle de membresía / suscripción / paquete («Comprar ahora») | la tarjeta compra directa: abre la hoja de pago | 🟡 sin página de detalle propia | `e12-hoja-compra` |
| 300-305 | Selector «Selecciona un negocio anfitrión» | hoja «Selecciona un estudio» desde «Ver todo» del Inicio | ✅ nuevo en este PR | `g07-hoja-estudios` |
| 320-336 | Foto de perfil (cámara / fototeca) | la foto es de la ficha de cada estudio | ⛔ a nivel de cuenta | — |

## Diferencias globales
- Las subpantallas de cuenta (Mis bonos, Amigas, Métodos de pago…) son del portal del estudio y no llevan la barra de 4 pestañas global del vídeo.
- «Bonos» en lugar de «Membresías». Moneda: euros.

## No verificado
- **iPhone o simulador de iOS**: ninguno. No hay runtime de iOS instalado y la descarga (8–9 GB) está pendiente de decisión. Alternativa documentada en `e2e/sim/LEEME.md`.
- Flujos reserva, bono, regalo y suscripción: solo hasta la hoja de pago, en Chrome, con Stripe bloqueado. Ningún cobro posible.
