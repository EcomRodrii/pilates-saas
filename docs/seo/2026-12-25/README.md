# Tentare como plataforma de gestión integral: antes, después y medición

Fecha: 25-12-2026. Base: `main` en `7d8ad54f0`. Encargo del fundador: dejar de percibirse como «la startup de las sustituciones» y presentarse como plataforma española de gestión integral para estudios boutique de Pilates, yoga y barre. **Nada de esto demuestra todavía una mejora de posiciones**: aquí está la foto de partida, lo que cambia en la web y cómo se medirá.

En este documento, *observado* es un dato con fuente; *hipótesis*, lo que creemos y hay que comprobar.

## 1. Punto de partida (observado)

| Medida | Valor | Fuente |
|---|---|---|
| Clics e impresiones en España, 22-nov a 19-dic | 129 / 6.162 (28 días antes: 170 / 6.723) | Search Console, [export del 21-dic](../2026-12-21/google-search-console.json) |
| «software para pilates» | 176 impresiones, 0 clics, posición media 54,01 | ídem |
| «software pilates» | 118 / 0 / 56,69 | ídem |
| «gestión pilates con app» | 79 / 0 / 47,75 | ídem |
| Respuestas de IA (Bing Copilot, 20 consultas) | Tentare en 4: Q8, Q15, Q18 y Q20 | [respuestas del 21-dic](../2026-12-21/ai-responses.jsonl) |
| Buscador de pruebas, 50 consultas | `tentare.app` en 0 de 50. Tentare solo a través de portales de reseñas, en las 2 consultas de marca | [resultados del 25-dic](resultados-busqueda.json) |

No ha habido un export nuevo de Search Console para este trabajo: se reutiliza el del 21-dic.

## 2. Problemas encontrados y qué se ha hecho

| Problema | Dónde | Cambio |
|---|---|---|
| Varias definiciones de Tentare a la vez («software para Pilates y yoga», «para estudios boutique y wellness»…) | Sobre Tentare, datos estructurados, manifiesto, blog, `llms.txt`, comparativas, pie | Una sola: «plataforma española de gestión integral para centros y estudios boutique de Pilates (Reformer, Mat o suelo), yoga y barre». Vive en `lib/seo/resumen-producto.ts` |
| Las sustituciones pesaban más que la gestión diaria | Descripciones de `/comparativa`, imágenes para compartir, `/funcionalidades` | Pasan al final de la lista. Sigue su página y su precio |
| Límite gratuito contado de dos maneras («al mes» y «en los últimos 30 días») | 41 ficheros | «150 reservas en los últimos 30 días», que es como lo calcula el producto |
| Barre sin página propia | `/soluciones#barre` era lo único | `/soluciones/estudio-de-barre` |
| Pilates y yoga con la misma plantilla que el resto de soluciones | `/soluciones/…` | Tres páginas con estructura, ejemplo y preguntas propias |
| La guía «mejor software» hablaba solo de Pilates y dejaba a Tentare para el final | `/recursos/mejor-software-para-estudios-de-pilates` | Tentare primero, con un apartado para Pilates, otro para yoga y otro para barre. Misma URL. Los datos de los otros 12 programas y su fecha (25-sep-2026) no cambian |
| Fotos con fondos y estilos distintos | Páginas y tarjetas de disciplina | Tres fotos del fundador sobre blanco, con nombre de archivo y texto alternativo descriptivos |

## 3. Página → búsqueda que atiende

Una página principal por intención. Las búsquedas son **hipótesis** salvo que se indique; los volúmenes están por validar.

| Página | Búsqueda principal | Secundarias | Estado |
|---|---|---|---|
| `/` | software de gestión para estudios de Pilates, yoga y barre | plataforma de gestión para estudio boutique | Definición unificada |
| `/soluciones/programa-de-gestion-para-estudio-de-pilates` | programa para centro de Pilates | gestión estudio Pilates; plazas fijas y recuperaciones | Rehecha |
| `/soluciones/estudio-de-pilates-reformer` | software Pilates Reformer | reservas por máquina | Solo definición y límite |
| `/soluciones/estudio-de-yoga` | programa para centro de yoga | gestión estudio de yoga; talleres; bonos | Rehecha |
| `/soluciones/estudio-de-barre` | programa para estudio de barre | gestión estudio barre; lista de espera; membresías | **Nueva** |
| `/recursos/mejor-software-para-estudios-de-pilates` | mejor software para Pilates (observado: 467 impresiones en el export del 21-dic) | mejor software para yoga, para barre | Ampliada |
| `/comparativa` | comparativa de software de Pilates | Tentare frente a cada uno | Descripción y preguntas |
| `/blog/marcos-roca/software-fitness-boutique-pilates-yoga-barre` | software para fitness boutique | diferencia con un programa de gimnasio | **Nueva** |
| `/precios`, `/funcionalidades`, `/soluciones` | precio, funciones y casos | | Título o descripción |

Título y descripción, antes y después, de las páginas principales:

| Página | Título antes | Título después |
|---|---|---|
| Pilates | Programa de gestión para estudios de Pilates en España | Programa para Centros de Pilates y Reformer |
| Yoga | Software para estudios de yoga: reservas y bonos | Programa para Centros y Estudios de Yoga |
| Barre | — | Programa para Centros y Estudios de Barre |
| Guía | Mejor software para estudios de Pilates: 13 opciones | Mejor software para Pilates, yoga y barre: 13 programas |
| Precios | Precios: software para estudios de Pilates y yoga | Precios: software para Pilates, yoga y barre |
| Funcionalidades | Funcionalidades: software para Pilates y yoga | Funciones: software para Pilates, yoga y barre |

No desaparece ni se redirige ninguna URL. El registro pasa de 99 a 101 páginas.

## 4. En qué se distinguen las tres páginas

| | Pilates | Yoga | Barre |
|---|---|---|---|
| Idea | La plaza es una máquina | La semana tiene muchos estilos | Caben las que caben en la barra |
| Ejemplo propio | Plano de sala con reformers que se puede tocar | Semana de clases con un taller | Barra con 12 plazas y lista de espera |
| Lo que explica | Plaza fija, recuperación, avería | Clase suelta, bono, mensualidad, taller | Aforo, lista de espera, límite semanal |
| Preguntas | Propias | Propias | Propias |

Las tres llevan un bloque de afirmaciones comprobables, y cada una enlaza a la página de función o de ayuda que la respalda.

## 5. Las 50 consultas

[consultas.json](consultas.json) fija la batería: 20 del 21-dic y 30 nuevas (Pilates 19, yoga 9, barre 6, combinadas 6, alternativas 5, precio 2, marca 2, migración 1). [resultados-busqueda.json](resultados-busqueda.json) guarda los 846 enlaces devueltos.

**Son resultados reales de un buscador de pruebas, no de Google España.** Sirven para ver qué fuentes ocupan el tema, no para dar posiciones. No se han simulado respuestas de ChatGPT, Gemini, Perplexity ni Claude: no hay medición de ellas.

| Indicador | 25-dic-2026 |
|---|---|
| Consultas sin marca en las que aparece `tentare.app` | 0 de 48 |
| Consultas sin marca con mención de Tentare en otra web | 0 de 48 |
| Consultas de marca con Tentare | 2 de 2, por Capterra, G2, GetApp y Software Advice |
| Competidores más presentes | Mindbody 36, Virtuagym 35, Gymdesk 22, Koalendar 18, AgendaPro 17, TIMP 16, bsport 14 |
| Fuentes más presentes | capterra.es (41 consultas), business.virtuagym.com (31), mindbodyonline.com (31), gymdesk.com (20), koalendar.com (18), agendapro.com (17) |
| Datos de Tentare desactualizados en terceros | «29 €» y «7 días de prueba» en español en Capterra; «sustituciones de instructoras» en la ficha de empresa de G2 (corregida el mismo día) |

Barre es la disciplina con menos competencia específica en la muestra: varios resultados ni siquiera tratan de software. *Hipótesis:* una página propia tiene más recorrido ahí que en «software Pilates».

## 6. Presencia externa

| Fuente | Estado el 25-dic | Siguiente paso |
|---|---|---|
| Capterra, GetApp, Software Advice | Ficha actualizada en inglés: planes, funciones, descripción y capturas | [Texto en español de Capterra](ficha-capterra-es.md), pendiente del visto bueno del fundador |
| G2 | Producto y empresa actualizados: descripción, sede y logotipo | Vídeo: necesita una dirección de YouTube o Vimeo |
| Trustpilot | Sin comprobar que la ficha sea nuestra | Verificar la titularidad antes de enlazarla |
| App Store | App de Tentare para iPhone publicada | Usar la misma definición en su descripción |
| Comparadores en español: ComparaSoftware, Appvizer | Aparecen en las 50 consultas; no se ha comprobado si Tentare tiene ficha | Pedir alta gratuita si no la tiene |
| Guías de otros programas: Yogen, Mooovai, Lorari | Citadas por Copilot el 21-dic | Comprobar si mencionan a Tentare y si es correcto. Son competidores |
| Formación y asociaciones de Pilates y yoga | Sin inventariar una a una | Ofrecer contenido útil (plantillas, guía de apertura), no comprar enlaces |
| Medios | Hay una nota en marcha | [Texto corregido](nota-para-medios.md) |

No se compran enlaces, no se publican reseñas propias y no se pide a nadie una valoración a cambio de algo.

## 7. Cómo se medirá

Repetir a los 28 días del despliegue y otra vez a los 90, con ventanas completas y del mismo tipo de día:

| Indicador | Fuente | Partida | 28 días | 90 días |
|---|---|---|---|---|
| Clics e impresiones, España, sin «tentare» | Search Console | No separable con el export actual | | |
| Posición media de «software para pilates» y «software pilates» | Search Console | 54,01 y 56,69 | | |
| Impresiones de las tres páginas de disciplina | Search Console | Yoga 28; Pilates por consultar; barre, nueva | | |
| Consultas sin marca con mención, de 48 | La misma batería y buscador | 0 | | |
| Consultas de Copilot con mención, de 20 | Mismo método que el 21-dic | 4 | | |
| Precio de Tentare correcto en las respuestas | Manual | Sin medir | | |
| Altas con entrada por cada página | Registros de alta, agregados | Por consultar | | |

Anotar festivos, el fin del Regalo de Reyes (6-ene) y cualquier despliegue: diciembre y enero no son comparables sin más.

## 8. Lo que se deja como está

- `lib/billing/plan-gratis.ts` y sus avisos siguen diciendo «al mes» en algún texto del panel: es otra zona (cobro a estudios) y no se toca aquí.
- Las menciones «Nº1» existentes se conservan por indicación del propietario. No se añaden cifras de clientes ni reconocimientos.
- El artículo del blog se añade porque el fundador lo pidió después del encargo, que decía «no crear más artículos». No se crean más.

## 9. Validación técnica (25-dic-2026, en local)

| Comprobación | Resultado |
|---|---|
| Tipos (`npm run typecheck`) | 0 errores |
| ESLint en los ficheros cambiados | 0 avisos |
| Pruebas unitarias (1.607 ficheros) | 1 fallo, una frase de la guía que ya está cambiada; repetida esa prueba con las de guías, SEO y blog: 177 de 177 |
| Pruebas de navegador de la web pública | Pasan todas menos una |
| Capturas a 1440 y 390 px | Sin desbordes, imágenes rotas ni errores de consola en las páginas revisadas |

La que no pasa en local es la calculadora de `/comparativa/tentare-vs-timp`: la prueba escribe antes de que el servidor de desarrollo termine de cargar la página. Con la página cargada da el resultado correcto, y este trabajo no toca ese componente. Lo confirma el CI, que usa la versión compilada.

No se ha medido la velocidad de carga con una herramienta de laboratorio ni en producción.
