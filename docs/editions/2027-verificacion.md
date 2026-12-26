# Tentare Editions 2027 — registro de verificación

Repasado entero el **26-dic-2026** contra `main` (`769af93ea`) y revisado otra vez con `d00d826c3`, que no cambia ninguna novedad. El contenido vive en `lib/editions/2027/contenido.ts`; aquí
queda con qué se comprobó cada novedad. **51 entradas: 50 novedades y una «Próximamente» (Wellhub), que no cuenta.**

Cómo leerlo:

- **Código** y **Prueba** son el fichero donde se ve y el test que lo protege (los ejecuta el CI de cada PR; en esta
  revisión se leyeron, no se volvieron a ejecutar todos). «—» en Prueba: no hay un test propio, se comprobó leyendo el código.
- **Estado** es lo que la página enseña. «Hay que activarla» significa que el estudio tiene que encenderla o configurarla.
- **Migraciones**: el control de deriva entre `main` y producción estaba en verde el 26-dic-2026.
- `lib/editions/2027/contenido.test.ts` vigila que cada guía exista y esté publicada, que cada pantalla del panel exista, que
  las escenas solo enlacen novedades vivas y que no se cuele nada apagado o congelado.

### 01 · En su bolsillo

| Novedad (ancla) | Tipo | Estado | Dónde | Plan | Código | Prueba | Fuente |
|---|---|---|---|---|---|---|---|
| `tentare-en-el-app-store` | Lanzamiento | Disponible (App Store) | iPhone | Todos | `components/nativo/BotonApple.tsx` | `lib/nativo/puente.test.ts` | App Store: «Tentare» 1.0.1 (4 y 11-dic-2026) · ios/ · #2487 #2488 #2491 #2587 #3002 |
| `la-nueva-app-de-tus-clientes` | Lanzamiento | Disponible | iPhone, app web | Todos | `app/app/(global)/bandeja/page.tsx` | `lib/student/error-de-version.test.ts` | #3195 · #3176 · #3177 · 125fb7242 · 7702559d2 |
| `reservar-y-pagar-en-una-pantalla` | Lanzamiento | Disponible | iPhone, app web | Todos | `components/student/domain/HojaPagarYReservar.tsx` | `lib/student/texto-espera.test.ts` | #3191 · 225af7c0d · ce05cdd8b · bbda32b5e |
| `app-iphone-y-app-web` | Mejora | Disponible | iPhone, app web | Todos | `app/portal/[slug]/manifest.webmanifest` | `lib/student/instalar-app.test.ts` | app/portal/[slug]/manifest.webmanifest · capacitor.config.ts · lib/nativo/puente.ts |
| `clases-online` | Mejora | Hay que activarla | iPhone, app web | Todos | `components/ondemand/pantalla-clases-online.tsx` | `lib/ondemand/ondemand.test.ts` | 6a376f936 · 052b400e3 · c3352eb2b |
| `bandeja-de-mensajes` | Mejora | Disponible | iPhone, app web | Todos | `app/app/(global)/bandeja/page.tsx` | `lib/mensajeria/bandeja-global.test.ts` | bfe12a4e1 |
| `cambiar-correo-y-contrasena` | Mejora | Disponible | iPhone, app web | Todos | `app/app/(global)/cuenta/datos/page.tsx` | `lib/cuenta/cambio-acceso.test.ts` | #3154 · app/app/(global)/cuenta/datos/page.tsx |
| `borrar-su-cuenta` | Mejora | Disponible | iPhone, app web | Todos | `components/student/domain/MisDatos.tsx` | `lib/cuenta/borrar-cuenta.test.ts` | #2512 · #2589 |

### 02 · Te encuentran

| Novedad (ancla) | Tipo | Estado | Dónde | Plan | Código | Prueba | Fuente |
|---|---|---|---|---|---|---|---|
| `estudios-por-ciudad-y-disciplina` | Lanzamiento | Disponible | web | Todos | `app/estudios/page.tsx` | `lib/descubrir/portal.test.ts` | #3332 · app/estudios/page.tsx · lib/descubrir/portal.ts |
| `buscador-de-estudios` | Lanzamiento | Disponible | iPhone, app web | Todos | `app/app/(global)/buscar/page.tsx` | `lib/descubrir/modelo.test.ts` | 1c87e60ea · 4e215fbbe · 1cbe19e71 · components/configuracion/buscador-en-la-app.tsx |
| `seguir-a-tu-estudio` | Lanzamiento | Disponible | iPhone, app web | Todos | `lib/student/use-seguir.ts` | `e2e/app-descubrir.spec.ts` | #3180 |
| `mapa-al-reservar` | Mejora | Disponible | web, widget, iPhone, app web | Todos | `components/student/domain/MapaFicha.tsx` | `e2e/reservar-pago-kit.spec.ts` | #3317 · components/reserva/ficha-clase-momence.tsx · e2e/reservar-pago-kit.spec.ts |
| `correo-reserva-confirmada` | Mejora | Disponible | web, widget | Todos | `lib/reservas/cola-confirmacion.ts` | `lib/reservas/cola-confirmacion.test.ts` | #3317 · lib/reservas/cola-confirmacion.ts · migración 20261223200000 |
| `tu-ficha-en-buscadores` | Mejora | Disponible | web | Todos | `app/estudios/[slug]/page.tsx` | `lib/descubrir/ficha-google.test.ts` | cab3f54c0 · d2dd4300a |

### 03 · Comunidad

| Novedad (ancla) | Tipo | Estado | Dónde | Plan | Código | Prueba | Fuente |
|---|---|---|---|---|---|---|---|
| `amigas` | Lanzamiento | Disponible | iPhone, app web | Todos | `components/student/domain/QuienVa.tsx` | `e2e/student-amigas.spec.ts` | #3073 · 57a3263a9 · migraciones amigas_en_la_app, invitaciones_clase |
| `constancia` | Lanzamiento | Disponible | iPhone, app web | Todos | `app/portal/[slug]/page.tsx` | `lib/student/nivel.test.ts` | 85d3e4bdb · migraciones objetivos_personales, ranking_constancia, perfil_global |
| `feed-del-estudio` | Mejora | Disponible | iPhone, app web, panel | Todos | `lib/descubrir/servidor.ts` | `lib/descubrir/novedades.test.ts` | #3177 |
| `valoraciones` | Mejora | Disponible | iPhone, app web, panel | Todos | `lib/portal-tema/valoracion.ts` | `lib/valoraciones/agregado.test.ts` | 36c6fb610 · migración valoraciones_una_por_combinacion |
| `resenas-con-premio` | Mejora | Hay que activarla | iPhone, app web, panel | Todos | `lib/configuracion/secciones.ts` | `lib/valoraciones/premio-contrato.test.ts` | Changelog 1.20 |

### 04 · Tu día a día

| Novedad (ancla) | Tipo | Estado | Dónde | Plan | Código | Prueba | Fuente |
|---|---|---|---|---|---|---|---|
| `crear-clase-en-una-pagina` | Lanzamiento | Disponible | panel, iPhone, app web | Todos | `components/calendario/formulario-nueva-clase.tsx` | `lib/calendario/nueva-clase.test.ts` | 05a1762f7 · 090f46fa2 · a48270f61 · 991b69048 · #3209 · #3272 |
| `check-in-con-un-escaneo` | Lanzamiento | Disponible | iPhone, app web, panel, Manager | Todos | `components/manager/BarraDelEquipo.tsx` | `e2e/manager-escaner.spec.ts` | 311925146 · #3088 · #3230 |
| `tentare-manager` | Lanzamiento | Disponible | Manager | Todos | `components/manager/ShellManager.tsx` | `e2e/manager-propietaria.spec.ts` | #3230 · #3349 · #3365 · #3374 · lib/gestion/actor-reglas.ts |
| `pasar-lista` | Mejora | Disponible | Manager, iPhone, app web | Todos | `lib/asistencia/lista-clase.ts` | `lib/asistencia/lista-clase.test.ts` | #3225 · lib/asistencia/lista-clase.ts |
| `lista-de-espera-honesta` | Mejora | Disponible | iPhone, app web, web | Todos | `lib/student/texto-espera.ts` | `lib/student/texto-espera.test.ts` | bbda32b5e |
| `panel-nuevo` | Mejora | Disponible | panel | Todos | `lib/estudio/interruptores.ts` | `e2e/panel-nuevo-secciones.spec.ts` | Changelog 1.20 · #3088 |

### 05 · Membresías y pagos

| Novedad (ancla) | Tipo | Estado | Dónde | Plan | Código | Prueba | Fuente |
|---|---|---|---|---|---|---|---|
| `membresias` | Lanzamiento | Disponible | panel | Todos | `components/membresias/contratadas.tsx` | `e2e/membresias-contratadas.spec.ts` | #3204 · #3192 · #3198 |
| `cuotas-con-tus-reglas` | Lanzamiento | Hay que activarla | panel | Todos | `components/membresias/editor-tarifa.tsx` | `e2e/cuota-completa-lista-espera.spec.ts` | migraciones limite_mensual_cuotas, cuota_sesiones_por_actividad, cuota_cancelacion_tardia_gasta_clase, mensualidades_espera_capacidad_preaviso |
| `clase-fija-con-cuota-repartida` | Lanzamiento | Hay que activarla | panel | Todos | `supabase/migrations/20261224100000_plaza_fija_con_reparto.sql` | `e2e/plaza-fija-al-asignar-cuota.spec.ts` | #3307 · migración plaza_fija_con_reparto · components/membresias/editor-tarifa.tsx |
| `bono-cuando-la-cuota-se-agota` | Mejora | Disponible | iPhone, app web, web, panel | Todos | `lib/bono-logic.ts` | `supabase/tests/rls-bono-con-cuota-agotada.test.ts` | #3285 · #3296 |
| `recuperaciones-en-la-semana` | Mejora | Hay que activarla | panel | Todos | `components/configuracion/tab-estudio-reservas.tsx` | `lib/recuperaciones/semana-es-la-ventana-contrato.test.ts` | Changelog 1.20 |
| `recuperar-por-cierre` | Mejora | Hay que activarla | panel | Todos | `app/api/cron/recuperaciones-semanales/route.ts` | `lib/recuperaciones/barrido-cierre.test.ts` | #3245 · migración recuperaciones_automaticas |
| `pausar-una-membresia` | Mejora | Disponible | panel | Todos | `lib/pausas/reglas.ts` | `e2e/pausa-membresia.spec.ts` | #3058 |
| `mes-a-mes` | Mejora | Disponible | panel | Todos | `app/(dashboard)/cobros/page.tsx` | `e2e/cobros-mes-a-mes.spec.ts` | 5a155b7e3 · 82fc0c205 |
| `penalizaciones-a-tu-manera` | Mejora | Hay que activarla | panel | Todos | `components/configuracion/tab-estudio-reservas.tsx` | `e2e/penalizaciones-aprobar-servidor-dice-no.spec.ts` | Changelog 1.20 |

### 06 · Crecimiento

| Novedad (ancla) | Tipo | Estado | Dónde | Plan | Código | Prueba | Fuente |
|---|---|---|---|---|---|---|---|
| `rendimiento` | Lanzamiento | Disponible | panel | Según el plan | `lib/nav-config.ts` | `e2e/rendimiento-capturas.spec.ts` | #3229 · #3258 · components/rendimiento/pantalla.tsx · lib/billing/entitlements.ts |
| `campanas-y-autopilot` | Lanzamiento | Hay que activarla | panel | Según el plan | `components/rendimiento/pantalla.tsx` | `lib/decision/autonomia.test.ts` | Crecimiento F2 y F3 · 8752a0fe0 · 92ce207ab · 518e38a6a · #3229 |
| `de-donde-llega-cada-cliente` | Lanzamiento | Disponible | panel | Todos | `lib/enlaces-estudio.ts` | `lib/crecimiento/campanas.test.ts` | Crecimiento F1 · c45d81efd · 20b1bcc8d · f72195a62 |
| `tenti-en-inicio` | Mejora | Disponible | panel | Según el plan | `lib/estudio/interruptores.ts` | `e2e/inicio-adaptativo.spec.ts` | Changelog 1.20 · #3229 |
| `deudas-por-whatsapp` | Mejora | Disponible | panel | Todos | `components/cobros/ficha-deudora.tsx` | `lib/cobros/mensaje-deuda.test.ts` | 9fd82a144 · ce2bc22a8 |
| `avisos-y-correos` | Mejora | Disponible | iPhone, app web, panel | Todos | `lib/inngest/valoraciones.ts` | `lib/valoraciones/sin-correo.test.ts` | Changelog 1.20 |

### 07 · Tu marca

| Novedad (ancla) | Tipo | Estado | Dónde | Plan | Código | Prueba | Fuente |
|---|---|---|---|---|---|---|---|
| `apariencia` | Lanzamiento | Hay que activarla | iPhone, app web, web, widget | Todos | `app/reservar/[slug]/page.tsx` | `lib/reservar/precedencia-tema.test.ts` | #3178 · #3181 · 535ffda14 |
| `pagina-de-reservas-a-tu-manera` | Mejora | Hay que activarla | web | Todos | `components/configuracion/aspecto-pagina-reservas.tsx` | `e2e/reservar-presentacion.spec.ts` | #3308 · #3314 · components/configuracion/aspecto-pagina-reservas.tsx |
| `apps-e-integraciones` | Mejora | Disponible | panel | Todos | `lib/apps/catalogo.ts` | `e2e/apps-e-integraciones.spec.ts` | Changelog 1.20 |
| `urban-sports-club` | Mejora | En pruebas | panel | Todos | `lib/plataformas/pedir-acceso.ts` | `lib/plataformas/requisitos.test.ts` | e45305520 |
| `wellhub` | Mejora | Próximamente | panel | — | `lib/plataformas/pedir-acceso.ts` | `lib/plataformas/requisitos.test.ts` | e45305520 |
| `etiquetas-con-color` | Mejora | Disponible | panel | Todos | `components/configuracion/tab-etiquetas.tsx` | `e2e/configuracion-etiquetas.spec.ts` | Changelog 1.20 |
| `academy` | Mejora | Disponible | panel | Todos | `lib/migracion/recorrido.ts` | `e2e/academy-curso.spec.ts` | Changelog 1.20 |

### 08 · Confianza

| Novedad (ancla) | Tipo | Estado | Dónde | Plan | Código | Prueba | Fuente |
|---|---|---|---|---|---|---|---|
| `firma-de-acuerdos` | Lanzamiento | Hay que activarla | iPhone, app web, panel | Todos | `components/configuracion/tarjeta-firma-acuerdos.tsx` | `e2e/student-firma-acuerdos.spec.ts` | #3155 · 3470b23c3 · 8ad370679 · migraciones firma_acuerdos, plantillas_acuerdos |
| `usuarios-y-permisos` | Mejora | Disponible | panel | Todos | `app/(dashboard)/configuracion/usuarios/page.tsx` | `e2e/usuarios-permisos.spec.ts` | #3260 |
| `sesiones-abiertas` | Mejora | Disponible | panel | Todos | `app/api/auth/cuenta-seguridad/route.ts` | — | #3261 |
| `datos-de-salud` | Mejora | Disponible | panel | Todos | `lib/ai/ia-datos-de-salud.ts` | `lib/ai/ia-datos-de-salud.test.ts` | #3147 · #3150 · #3170 |

## Lo que se corrigió respecto a la versión anterior (38 novedades, 21-dic-2026)

| Decía | Qué es verdad | Qué se hizo |
|---|---|---|
| El buscador de la app filtra por disciplina y zona | En la app se busca por nombre o ciudad; ciudad **y** disciplina, en `tentare.app/estudios` | Son dos novedades distintas |
| Seguir a un estudio en cualquier sitio te hace cliente | Solo desde su ficha en la app | Texto corregido |
| Tener ficha es salir en Google | La ficha solo se deja indexar cuando el estudio tiene actividad | Se dice en la nota |
| Tentare Manager es «el panel en tu móvil» | Es una web móvil propia (`admin.tentare.app/manager`), distinta según el rol. No está en el App Store | Descrita así, sin mencionar tiendas |
| Campañas y Autopilot, en «Mi web → Widgets», y Autopilot «escribe en automático» | Están en Rendimiento. Autopilot empieza en pausa, pide permiso y depende del plan | Ruta, plan y condición corregidos |
| El Inicio es una conversación con Tenti | Inicio enseña el estudio; Tenti tiene su caja, para propietario y gerencia, con un cupo al mes según el plan | Texto y plan corregidos |
| Quien recibe un aviso no recibe el correo | Solo pasa con «valora tu clase» | Frase acotada |
| Una pausa «vuelve sola» | Solo si tiene fecha de vuelta | Frase acotada |
| Se recupera «esa misma semana» | Puede reservar otra clase de esa semana si queda plaza | Frase acotada |
| Tentare «se recupera sola» de una caída | Reintenta las lecturas ante un fallo breve de la base | Pasa a Correcciones, con ese alcance |
| En la web se ve el mapa siempre que se reserva | Sale en la pantalla donde se paga la clase; en la app, al reservar cualquiera | Se dice en la nota |
| Autopilot, fotografiado dentro de «Mi web → Widgets» | Está en Rendimiento | Captura nueva |
| La firma de acuerdos sirve en cualquier sitio | Se firma en la app | Se dice en la nota |
| Wellhub, junto a Urban Sports Club | Wellhub: «Próximamente». Urban Sports Club: en pruebas con algunos estudios | Dos entradas con su estado |
| «Todo ya está disponible, sin instalar nada» y similares | Hay cosas que se activan, dependen del plan o piden un iPhone | Frases globales eliminadas; cada novedad lleva su estado |

## Fuera de la edición, a propósito

| Qué | Por qué |
|---|---|
| Reservas y pago por WhatsApp | Apagado; pendiente de Meta |
| Tentare Manager como app de iPhone | Espera a TestFlight. Lo que se anuncia es la web móvil |
| Editor de la página de reservas | Interruptor apagado de serie |
| Tentare Payments, modo kiosko, Wallet | En pruebas o congelado |
| Network | Congelado |
| IA con fichas o notas de salud | Desactivada |
| ClassPass | «Próximamente» y sin fecha: no aporta decirlo aquí |

## Contraste

Calculado con la fórmula de WCAG sobre los colores de la hoja (AA pide 4,5:1 para texto normal). Lo más justo de cada parte:

| Parte | Peor caso |
|---|---|
| Texto de los ocho capítulos | 13,3:1 (lavanda) |
| Etiquetas de estado, en el color del capítulo | 4,9:1 (sol) |
| Texto de las cinco escenas | 6,2:1 (arriba de «Y tú, a casa»); la luz solo cambia rápido en el margen vacío de abajo |

## Medidas

Portada recién abierta, en un MacBook de 8 GB con Chrome y `next dev` (en producción el LCP depende de la red; aquí sirve para comparar
anchos y ver qué elemento manda). La interacción es la más lenta entre cambiar de disciplina y buscar «bono» en el índice.

| Ancho | LCP | Elemento | CLS | Interacción | Imágenes al abrir |
|---|---|---|---|---|---|
| 390 px | 388 ms | foto de la portada | 0 | 64 ms | 725 KB |
| 768 px | 416 ms | foto de la portada | 0 | 56 ms | 644 KB |
| 1440 px | 372 ms | foto de la portada | 0 | 56 ms | 746 KB |

## Buscadores y asistentes de IA

| Qué | Dónde | Estado |
|---|---|---|
| Título, descripción, canónica e imagen para redes de `/editions` y `/editions/2027` | `lib/seo/paginas.ts`, `app/editions/` | Hecho; prueba en `lib/seo/` |
| Sitemap: solo entra cuando la edición está abierta | `app/sitemap.ts` | Hecho; la regla se prueba en `lib/editions/publicacion.test.ts` |
| Datos estructurados: ruta de navegación, colección con las novedades enlazadas una a una y preguntas | `components/editions/2027/datos-estructurados.tsx` | Hecho |
| Frase que define la edición y seis preguntas respondidas en la primera frase | `lib/editions/2027/preguntas.ts` | Hecho; salen de `contenido.ts` y lo vigila `contenido.test.ts` |
| Cada novedad con su enlace propio (`/editions/2027#<id>`) | índice de la página | Hecho; prueba en `e2e/editions.spec.ts` |
| `llms.txt`, enlaces desde la web, IndexNow y Search Console | `PUBLICAR.md` | Cuando la edición esté abierta: hasta entonces llevarían a un 404 |

Las preguntas se marcan como FAQPage para que un asistente lea bien cada respuesta. Google dejó de enseñar
el desplegable de preguntas a la mayoría de webs en 2023, así que no se espera en sus resultados.

## Pruebas de esta revisión (26-dic-2026, en local)

| Qué | Resultado |
|---|---|
| `lib/editions/**`, `lib/seo/*` y catálogo de analítica | 147 de 147 |
| `e2e/editions.spec.ts`: puerta de publicación | 9 de 9 |
| `e2e/editions.spec.ts`: la página | 13 de 13 |
| Recorrido entero, pantalla a pantalla, a 390, 768 y 1440 px | Mirado; sin nada cortado ni tapado |
| Títulos a 360 y 390 px | Ninguno se sale de su columna |
| Enlaces | 112 destinos; ningún ancla rota, las 20 guías responden 200 y las 29 pantallas del panel existen. El CI cazó que «Reseñas con premio» abría una tarjeta con un nombre equivocado: corregido, y `lib/configuracion/destino.test.ts` lo vigila |

La prueba del índice encontró un fallo real: lo que se escribía en el buscador antes de que la página respondiera no filtraba la
lista. Está corregido en `indice-novedades.tsx`. Los tipos (`tsc`) y la compilación los pasa el CI.

Las capturas de la app son de la misma tarde que cuentan las escenas (jueves 7 de enero, Reformer a las 19:00). En «Apariencia»
la vista previa del móvil enseña la captura real del Inicio, porque el andamiaje del panel no siembra la app dentro del marco.

## Antes de aprobar

1. Si entra algo en `main` que cambie una novedad, se corrige `contenido.ts` y esta tabla.
2. Vuelve a mirar los tres estados que cambian sin tocar código: Wellhub, Urban Sports Club y la versión del App Store.
3. Las capturas se rehacen con `e2e/editions-capturas.spec.ts` (ver `PUBLICAR.md`).
