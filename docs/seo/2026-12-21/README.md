# Descubrimiento de Tentare: SEO y respuestas de IA

Fecha local: 21-12-2026 (Europe/Madrid). Las mediciones empezaron el 20-12 en UTC. Base de trabajo: `main` actualizado, `3bca23065`. Sin cambios de producción, fusión, publicación, servicios nuevos ni acceso al panel privado. El PR propone cambios revisables de la web; su efecto orgánico todavía no está medido.

PR previos revisados: [#3156](https://github.com/EcomRodrii/pilates-saas/pull/3156), el último de SEO, mejora el descubrimiento de los estudios del directorio, una intención distinta de contratar Tentare; [#3091](https://github.com/EcomRodrii/pilates-saas/pull/3091) ya incorporó respuestas de producto/precio en Sobre Tentare, documentación de API, condiciones compartidas y medición. Se reutilizan ese registro y checker; no se repite la solución con otro esquema o llms.txt.

## Actualización del contenido solicitada por el propietario

La ampliación actualiza siete rutas públicas, aprovechando las 17 guías existentes. La home sustituye cinco descripciones genéricas y cuatro ventajas vagas por condiciones comprobables y enlaces a producto. El índice incorpora importación, widget, libreta y API mediante documentación existente. Bonos deja de presentar la plaza fija como cuarto plan y explica cuándo se concede una recuperación; clases fijas incorpora aprobación automática condicionada y evita un horizonte visual contradictorio. Sobre Tentare comparte esa respuesta visible con su FAQ habitual. No se crean páginas masivas ni se activan módulos. Las menciones Nº1 existentes se conservan; el posicionamiento nuevo se apoya en razones concretas para elegir, sin atribuirse un ranking independiente.

Fuentes de la revisión: `lib/db/supabase-data-admin.ts` (`solicitarPlazaFijaAlumna`, `motivoNoAprobacionAutomatica`, `aprobarPeticionAutomaticamente`), `lib/plazas-fijas-reglas.ts`, `components/ayuda/articulos/bonos-{tipos-de-bono,plazas-fijas,recuperaciones,limite-mensual-de-clases}.tsx`, las páginas actuales de calendario, espera, cobros e informes, y el registro de ayuda. Campañas de marketing y kiosco siguen congelados (`lib/feature-flags.ts`, `lib/frozen-features.ts`): no se promocionan por el mero hecho de tener código.

## Qué problema está demostrado

No se ha encontrado un bloqueo general de las páginas comerciales en la muestra HTTP. Portada, precios, soluciones, comparativas y recursos responden 200, con canonical de www, contenido inicial y sin noindex. Sí hay una superficie duplicada en admin, aunque sus canonicals ya apuntan correctamente a www: es una consolidación técnica, no prueba de una penalización.

La señal comercial más clara está en Search Console: España, 22-11 a 19-12-2026, Web basada en texto. `software para pilates` tiene 176 impresiones, 0 clics y posición media 54,01; `software pilates`, 118 / 0 / 56,69; `gestión pilates con app`, 79 / 0 / 47,75. Son medias de GSC, **no posiciones fijas, volúmenes de mercado ni un SERP controlado**. Las páginas de solución reciben poca exposición en esa ventana: Reformer 9 impresiones y yoga 28, ambas sin clics. La ausencia de una respuesta explícita de barre en `/soluciones` se comprueba en el HTML y en el registro, no en una estimación de volumen.

Hay 129 clics y 6.162 impresiones de la propiedad en España, frente a 170 / 6.723 en los 28 días anteriores (25-10 a 21-11). La posición media agregada es 16,15 frente a 9,22. No se puede atribuir ese cambio a un PR: cambian consultas, dispositivos y mezcla de páginas. Ordenador: 65 clics / 3.042 impresiones; móvil: 63 / 3.072; tablet: 1 / 48. Las dos consultas exactas `tentare` y `tentare app` suman 59 clics en las filas visibles. **No restamos esos 59 de los 129 para inventar clics sin marca**: el export de consultas suma 64 clics y el de páginas 65; hay cobertura parcial/anónima y discrepancias que requieren la fuente completa para una segmentación fiable.

Los datos de Google están en [google-search-console.json](google-search-console.json). Los ZIP originales permanecen fuera del repositorio público, con sus hashes registrados. Solo se versionan agregados y filas comerciales seleccionadas, sin cuentas, correos ni identificadores de clientes.

## Cambios propuestos y evidencia por URL

| URL | Antes desplegado | Después en esta rama (no desplegado) | Comprobación |
|---|---|---|---|
| `https://admin.tentare.app/precios` | 200; canonical www; sin noindex | 308 a la misma ruta de www | Test del proxy y del helper, sin consulta de datos |
| `https://admin.tentare.app/soluciones/estudio-de-pilates-reformer` | 200; canonical www | 308 a www; se conservan parámetros | Test del proxy |
| Otras páginas comerciales registradas de los grupos software, funcionalidades, soluciones y recursos en admin | Mismo código comercial disponible en ambos hosts; solo se sondearon precios y Reformer | Redirección exacta derivada del registro, sin lista paralela de páginas | Helper y límites negativos; no afirmar inspección HTTP de todas las copias |
| `https://admin.tentare.app/robots.txt` y `/sitemap.xml` | 200; robots permite páginas públicas; sitemap ya contiene URLs de www | 308 a los documentos de www | Test del proxy |
| `https://admin.tentare.app/` | 307 a login; login público sin sesión lleva noindex | Conserva ese flujo | Test de regresión; no se entra al panel |
| `https://www.tentare.app/` | Cinco tarjetas genéricas y ventajas como «Simplifica tu día a día» | Funciones y requisitos concretos: aforo/puestos, clase fija con cuota, catálogo combinado, Stripe/SEPA, margen sin gastos generales; cuatro razones de elección con enlaces | `copy-before.json`; E2E SSR y capturas |
| `https://www.tentare.app/funcionalidades` | 17 funciones agrupadas, sin recorrido a herramientas complementarias | Conserva las 17 guías; añade importación CSV/Excel, widget, libreta PDF y API con fuentes públicas | E2E SSR y capturas |
| `https://www.tentare.app/funcionalidades/bonos-y-membresias` | «Cuatro formas de cobrar»; recuperación descrita sin condiciones | Tres tipos de plan y clase fija sobre cuota; cancelación a tiempo, límite semanal, reparto y máximo mensual explicados | HTML/FAQ y visual actualizados; E2E SSR |
| `https://www.tentare.app/funcionalidades/plazas-fijas` | Solo aprobación manual en autoservicio; nota visual de seis semanas frente a seis meses en cuerpo | Aprobación manual o automática con reglas; horizonte del horario programado sin cifra contradictoria; política sin cuota aclarada | Fuente del servidor, E2E SSR |
| `https://www.tentare.app/sobre-tentare` | Seis respuestas; no una respuesta dedicada a clase fija/recuperación | Actualiza tipos de estudio y añade respuesta con condiciones y fuentes, en el HTML y FAQ existente | Array único y E2E SSR |
| `https://www.tentare.app/soluciones` | Título Pilates/reformer/yoga; no respuesta comercial explícita de barre | Sección `#barre`, configuración por tipo de clase, cuota requerida para clase fija, Stripe para bonos online, enlaces a precios y ayuda; título/descripción coherentes | E2E: HTML sin JS, canonical, sitemap, móvil/escritorio y capturas |
| `https://www.tentare.app/soluciones/estudio-de-pilates-reformer` | Título empieza por reservas; explica funciones, pero no distingue el caso de cinco semanas | Título alineado con su H1 de software Reformer; tabla de prueba que distingue cuota, clase fija, bono y recuperación, con límites y documentación | E2E: HTML, enlaces, canonical, sitemap y capturas |

No se cambian tarifas, disponibilidad del producto, promesas cuantitativas, motor de reservas ni cobros. Las condiciones descritas ya están documentadas en `components/ayuda/articulos/bonos-{plazas-fijas,recuperaciones,limite-mensual-de-clases}.tsx`; la página de barre explica que usa el motor existente, no una edición nueva. Las fechas de revisión solo cambian en las siete rutas cuyo contenido se edita. Network conserva sus reglas y su enrutado: las excepciones existentes de robots se registran como estado actual, no como permiso para ampliarlas.

`http-before.json` conserva el primer muestreo y las normalizaciones de dominio; `hosts-before.json`, el sondeo reproducible sin seguir redirecciones; `indexability-before.json`, el checker existente. Los documentos robots/XML no se validan como HTML. Los contadores del sitemap varían entre respuestas (203 y 232 en la sesión): contiene consultas dinámicas y no se interpreta esa diferencia como una pérdida de indexación. Las URLs de estudios/perfiles se excluyen de la evidencia versionada.

### Robots declarado frente a respuesta efectiva

El grupo `*` permite las rutas comerciales sondeadas. Googlebot, bingbot y OAI-SearchBot obtuvieron HTTP 200 y metadata de www en las peticiones de prueba. Esto usa **user agents declarados**, no IPs verificadas de esos motores; para probar acceso real hacen falta logs del servidor con fecha/IP y verificación del proveedor. OAI-SearchBot no es GPTBot ni ChatGPT-User. Robots no autentica ni garantiza desindexación. El login noindex y la separación de hosts son señales distintas.

HTTP del dominio sin www y de las variantes http termina en https www en el primer muestreo. No se crea otra constante de origen: las redirecciones usan `urlDe()` / `LEGAL.url`.

### Comparativa y guía: sin fusión

`/comparativa` es un hub comercial de Tentare frente a alternativas y acceso a fichas uno a uno. `/recursos/mejor-software-para-estudios-de-pilates` es una guía editorial de evaluación de 13 programas, con criterios, fuentes, metodología y enlaces al hub. Hay cruce de intención y enlaces, pero no basta para afirmar canibalización. GSC registra 4 impresiones del hub frente a 467 de la guía; sin export consulta×URL no sabemos si alternan para las mismas búsquedas. Se conservan ambas URLs, canonicals y enlaces. No se redirige ninguna a la otra.

### Indexación comprobada en Search Console

La inspección de URLs (datos del índice, **sin solicitar indexación ni prueba en vivo**) confirma que `/soluciones`, Reformer, `/comparativa` y la guía de mejor software están indexadas, con rastreo permitido, obtención correcta y canonical elegido «URL inspeccionada». Los últimos rastreos mostrados son 15-12, 11-12, 06-10 y 28-11, respectivamente; no son las fechas de esta propuesta. [gsc-inspections.json](gsc-inspections.json) guarda los campos sin identificadores privados de interfaz.

La ficha de cada URL muestra «Error temporal de procesamiento» en su apartado Sitemaps. Se contrastó con el **informe específico de Sitemaps**: tanto el alias sin www como el de www figuran Correcto, última lectura 20-12 y 202 páginas descubiertas en cada uno. Eso no equivale a 202 páginas indexadas ni demuestra un error del XML actual. [gsc-sitemaps.json](gsc-sitemaps.json). No se volvió a enviar ningún sitemap.

## Google y respuestas de IA: mediciones separadas

| Fuente | Estado y límites |
|---|---|
| Search Console | Acceso ya autorizado mediante interfaz pública de Chrome; export CSV, España verificada en filtro y export, últimos 28 días y comparación anterior. Sin API ni cambio de configuración del sitio. |
| Google Search público / AI Overview | La consulta Q1 devolvió CAPTCHA. No se resolvió ni se guardaron IPs/tokens. No medido en el panel de 20. |
| Bing convencional | El primer resultado observado correspondía a «software» genérico, no a la intención completa. No se usa como ranking competitivo. |
| Bing Copilot Search / Modo de IA | 20 consultas exactas, sin marcas, más repetición de Q1, Q2, Q9, Q13 y Q20; 25 respuestas guardadas. Interfaz pública sin sesión, español. País objetivo España, **país real de ejecución no verificado**. Modelo no expuesto. |
| ChatGPT, Perplexity, Gemini, Claude y sus APIs | No medidos: no hay acceso autorizado de medición establecido en esta sesión. Las respuestas de Bing no se presentan como resultados de esos motores. |
| Semrush MCP / Profound | No conectados/autorizados en las herramientas disponibles. Semrush figura sin instalar en el directorio. No se consumen unidades ni se contratan herramientas. |

[queries.json](queries.json) fija las 20 consultas; [ai-responses.jsonl](ai-responses.jsonl) guarda fecha, consulta, motor, superficie, texto, citas y clasificación de las cuatro marcas. Incluye la duplicación del live region de accesibilidad del contenedor: no se cuenta como otra respuesta ni duplica las citas. Una URL cuenta una vez por respuesta. Las rondas son navegaciones nuevas sin seguimiento conversacional; puede existir caché del proveedor y **no se presumen muestras estadísticamente independientes**. Dos consultas se recapturaron tras una respuesta todavía en generación y hubo una interrupción del navegador; solo entran las capturas guardadas con respuesta sustancial, no los intentos incompletos.

Clasificación manual: «recomendado» exige selección explícita o condicional, «lista» se separa de recomendar, y un título en referencias no equivale a mención en el cuerpo. Los precios y funciones que escribe el motor son **afirmaciones no verificadas del motor**, no una comparación comercial de Tentare.

| Marca | Aparece en primera ronda | Recomendación explícita/condicional | Lista sin recomendación | Enlace a dominio propio |
|---|---|---|---|---|
| Tentare | Q8, Q15, Q18, Q20 | Q15, Q18, Q20 | Q8, selección pendiente de confirmar reglas | Q8, Q15, Q18, Q20 |
| TIMP | Q12, Q13, Q19 | Q13, Q19 | Q12 | Q13, Q19 |
| bsport | Q9, Q12; título de referencia en Q13 | Q9 | Q12; Q13 solo título | Q9 enlaza su página de yoga |
| Momence | No observado | No observado | No observado | No observado |

Esto **no prueba que Momence no aparezca en otros motores, países o momentos**. Tentare pasa de recomendación genérica a selección explícita en Q20 en ambas rondas. Q13 cambia de TIMP/Mooovai a otras opciones; Q9 mantiene bsport como opción condicional. Q1 y Q2 siguen sin las cuatro marcas en las dos rondas. La estabilidad se mide por consulta, no se extrapola una tasa universal de visibilidad.

## Qué hacen los competidores y qué se puede concluir

TIMP, bsport y Momence son competidores de negocio elegidos por el usuario; OPEN, Trainingym, GymGest, Virtuagym y otros son competidores de búsqueda observados en esta muestra. No se inventan cuotas de mercado, tráfico, backlinks ni posiciones de los competidores.

- [TIMP Pilates](https://timp.pro/negocios-pilates/) y [yoga](https://timp.pro/negocios-yoga/) publican páginas sectoriales, funciones, FAQ, acceso a demostración y vídeo/testimonio. Son afirmaciones del proveedor; no se copian sus cifras de resultados. La consulta de barre cita además una comparativa editorial de TIMP y otra de Mooovai.
- [bsport](https://pro.bsport.io/es) y su [solución de yoga](https://pro.bsport.io/es/estudios/software-estudio-yoga) ofrecen una respuesta sectorial y enlaces de prueba/contacto. Q9 cita directamente esa solución. El fetch directo devuelve título español; el extractor web mostró una versión inglesa: no se presupone uniformidad entre superficies.
- [Momence Pilates](https://www.momence.com/pilates-studio-software/) y [yoga](https://www.momence.com/yoga-studio-software/) organizan producto por disciplina y enlazan historias y precios. La revisión de esas páginas no demuestra una recomendación para España: no hubo menciones en el panel Bing.

La relación observada es entre preguntas específicas y documentos sectoriales/explicaciones de uso. No demuestra qué señal del algoritmo causó una cita. Se priorizan respuestas propias comprobables y evidencia original, no copiar comparativas de vendedores.

## Diez fuentes externas más citadas

Orden por respuestas de las 25 que incluyen cada URL; desempate alfabético. [cited-sources.json](cited-sources.json) contiene Q y ronda exactas, incluidas las repeticiones. [source-pages.json](source-pages.json) conserva HTTP, título, encabezados y detecciones de marcas en texto HTML, sin copiar artículos enteros. Una mención en navegación tampoco es aval. Son fuentes **externas a Tentare**, principalmente de proveedores, no diez reseñadores independientes.

Tipos de acción: **P** arreglar página propia; **E** publicar evidencia original; **M** optar a mención editorial externa. M es propuesta, sin contactar ni pagar, y no está garantizada.

| Fuente | Veces | Consultas primera ronda (adicionales en JSON) | Competidores presentes en la fuente | Oportunidad concreta |
|---|---:|---|---|---|
| [OPEN Pilates](https://openmanagerapp.com/es/software-para-estudios-de-pilates) | 6 | Q3, Q7, Q18, Q20 | OPEN; no TIMP/bsport/Momence detectados | **P/E:** explicar en Reformer un recorrido aforo→reserva→bono→recibo, con captura ficticia reproducible y requisitos. Es web de rival, no objetivo de conseguir un enlace. |
| [Trainingym Pilates](https://trainingym.com/es/soluciones-estudios-pilates) | 6 | Q1, Q3, Q4, Q6, Q19 | Trainingym; bsport detectado en HTML | **P/E:** detallar capacidad real y qué pasa con una máquina bloqueada; publicar prueba reproducible, sin prometer ocupación. |
| [Virtuagym Pilates](https://business.virtuagym.com/es/software-pilates/) | 4 | Q5, Q6, Q20 | Virtuagym; ninguno de los tres detectado | **P:** llevar desde bonos/cuotas al caso de mensualidad y cinco semanas, con límites y enlace a ayuda. Parte implementada en Reformer. |
| [GymGest Pilates](https://gymgest.es/software-estudio-pilates) | 4 | Q2, Q5, Q7 | GymGest, TIMP, Trainingym y Virtuagym detectados | **P/E:** demostrar clase fija y recuperación sin confundirlas con devolución de bono. No proponer aparecer en la web comercial rival. |
| [Virtuagym yoga](https://business.virtuagym.com/es/software-yoga/) | 3 | Q9, Q11 | Virtuagym; ninguno de los tres detectado | **P/E:** en la solución de yoga, ampliar el ejemplo bono/estilo/cuota con evidencia de configuración; sin fingir un cliente real. |
| [Fitfox Pilates/yoga](https://fitfox.es/software-para-estudios-de-pilates-y-yoga/) | 3 | Q5, Q20 | Fitfox; ninguno de los tres detectado | **P:** responder al cambio desde hojas de cálculo con pasos y límites reales del importador. Ya hay página de cambio: no crear otra duplicada. |
| [Gym Software Pilates](https://gym.software/es/solutions/pilates-management-software) | 3 | Q1, Q3, Q18 | Gym Software; ninguno de los tres detectado | **E:** publicar un ejemplo trazable de cobro/recibo y diferencia entre pago manual y online, solo con flujo actual. La detección automática de «OPEN» en HTML no se toma como marca rival verificada. |
| [GesYoga yoga](https://www.gesyoga.com/software-gestion-centro-yoga/) | 3 | Q9, Q11 | GesYoga; TIMP detectado | **P:** explicar requisitos del cobro online y diferencia entre bono y clase fija para yoga, sin copiar cifras de ahorro de otra web. |
| [Vídeo axialia en YouTube](https://www.youtube.com/watch?v=YuVyOVz63E8) | 3 | Q2, Q5 | axialia en el título; no transcripción completa verificada | **E/M:** publicar en el canal propio una demo subtitulada de clase fija→cancelación→recuperación, con enlace a documentación. No pedir una mención en el vídeo de un rival ni asumir que su autor reseña terceros. |
| [Guía Yogen](https://yogen.app/guias/mejores-software-gestion-centros-yoga) | 3 | Q9, Q12 | Yogen, bsport, Virtuagym y Trainingym detectados | **M/E:** preparar ficha verificable de Tentare con requisitos, precios vigentes enlazados y método de prueba para una eventual evaluación editorial. Yogen también vende producto: declarar ese conflicto. Sin contacto. |

Otras fuentes citadas con una oportunidad editorial más concreta: la [comparativa Lorari](https://www.lorari.com/mejor-software-estudios-pilates-yoga/) (Q4) y la [guía de barre de Mooovai](https://www.mooovai.es/blog/mejor-software-estudio-barre-2027) (Q13). También son proveedores; antes de plantear una actualización hay que comprobar contenido, independencia, vigencia y si Tentare ya aparece. No son recomendaciones de comprar enlaces.

## Backlinks y enlazado interno

Search Console informa 143 enlaces externos y 3.126 internos; la tabla de dominios dice 36 sitios, de los que se guardan las primeras 25 filas. No son un índice exhaustivo ni datos filtrados por España. `gsc-links.json` y `gsc-link-domains.json` preservan la procedencia. Hay enlaces reportados desde Mooovai y Lorari: una futura oportunidad externa empieza verificando la URL exacta y si la mención existente es correcta, no solicitando a ciegas otra.

Sin perfiles de TIMP/bsport/Momence no puede medirse una brecha de backlinks. Tampoco se calculan toxicidad, Authority Score ni disavow. Los agregados de dominios/noticias no prueban calidad, relación pagada ni manipulación.

El registro, el menú y el pie ya enlazan las soluciones y las comparativas. Los tests del catálogo y navegación pasan; el muestreo HTTP conserva destinos comerciales. Se añaden enlaces contextuales desde las respuestas nuevas hacia precios y documentación de reglas, no una nueva lista masiva de enlaces. Una URL de «ficha-de-cliente» probada manualmente da 404, pero el menú actual ya usa «ficha-de-clienta»: se descarta como defecto del PR.

## Tres acciones siguientes, ordenadas por evidencia y esfuerzo

1. **Cerrar el diagnóstico de demanda y URLs (esfuerzo bajo).** GSC confirma impresiones genéricas sin clics y soluciones con poca exposición. Obtener export **consulta×página×país×dispositivo por día**, España, Web, 22-11–19-12 y 25-10–21-11, más los mismos 28 días del año anterior si existen. Incluir todos los resultados disponibles y cobertura/anónimos; separar marca Tentare, otras marcas e intención de contratar software frente a reservar una clase. La inspección de las cuatro URLs centrales ya está guardada. Para completar la cobertura ampliada de home, bonos, clases fijas y Sobre Tentare y seguir su evolución: estado indexado, canonical declarado/elegido, último rastreo y detección por sitemap. No pedir reindexación sin permiso ni deducir canibalización de títulos.
2. **Publicar evidencia original del problema operativo (esfuerzo medio).** Fuente: reglas actuales y pruebas del motor, no testimonios inventados. Montar estudio ficticio de 6 reformers con cuota semanal, un mes con cinco martes, cancelación a tiempo, recuperación y oferta de lista de espera. Grabar estado antes/después, reglas activas y resultado reproducible, sin dinero ni avisos reales. Para medir ocupación real después, hace falta consentimiento de un estudio, periodo/capacidad/cancelaciones/ofertas aceptadas, denominador y método de atribución. No prometer que cada oferta recupera ingresos. Vincular desde Reformer y yoga.
3. **Corregir o conseguir menciones en fuentes ya citadas (esfuerzo medio/alto).** Primero revisar las URLs exactas que GSC reporta desde Lorari/Mooovai y la guía de Yogen: hechos desactualizados, omisiones, conflicto comercial. Preparar una ficha pública comprobable y la evidencia del punto 2; decidir después si el propietario autoriza contacto. No hay outreach, compra ni garantía de inclusión en este trabajo. Para priorizar con backlinks reales: export de GSC «más enlaces de muestra» y de Semrush Backlink Analytics/referring domains para los cuatro dominios, con fecha, source URL, target URL, anchor, atributos, estado y first/last seen. No hace falta contratarlo para revisar este PR.

## Procedimiento y reproducción

Se aplican las cinco [skills oficiales de Semrush](https://github.com/semrush/skills/tree/019ab369403c0e816707edae6194fa3bb47dfcd0): competitor-gap (negocio/búsqueda/editorial separados), serp-analysis (intención y superficies), backlink-audit (GSC y límites), internal-link-audit (HTML/registro/destinos), technical-seo-audit (respuesta efectiva, canonical, robots y sitemap). La [referencia AWS](https://github.com/aws-samples/sample-llm-search-citation-analysis-with-amazon-bedrock) inspira guardar respuestas, menciones, citas y rondas por proveedor; aquí se usa JSONL local, sin desplegar AWS, SDK, API de pago ni copiar su implementación. No se ha reutilizado código de competidores ni contenido comercial ajeno.

Checks HTTP de solo lectura (no cambian producción; para entorno autorizado sustituir las bases):

```sh
python3 .agents/skills/tentare-seo-growth/scripts/check_seo.py --base https://www.tentare.app --path /soluciones --path /soluciones/estudio-de-pilates-reformer --path /comparativa --path /recursos/mejor-software-para-estudios-de-pilates --sitemap --max-pages 8
python3 scripts/seo/check-public-hosts.py --output /tmp/tentare-hosts.json
python3 scripts/seo/summarize-citations.py docs/seo/2026-12-21/ai-responses.jsonl
```

Si Python requiere bundle raíz, indicar uno existente con `SSL_CERT_FILE`; no desactivar TLS. Repetir un sondeo público tras un futuro despliegue no está incluido como «después» ya observado.

Validación local ligera ejecutada: 34 tests iniciales de registro/navegación/hosts y checker HTTP de 13 páginas sin errores (más 8 entradas muestreadas del sitemap con solapamiento). Tras ampliar contenido, 40 tests locales pasan; `resumen-producto.test.ts` no puede arrancar aquí porque este checkout no tiene dependencias (`clsx` transitivo). Se deja su ejecución con dependencias al CI, sin instalar paquetes ni declarar esa prueba pasada. `git diff --check`. No build, typecheck completo ni Playwright en el Mac.

GitHub Actions ejecuta los gates existentes (tipos, lint, unitarios, build y E2E). Se añaden dos pruebas de integración del proxy y nueve E2E de contenido/SSR/móvil/escritorio. Las capturas `barre-*` / `cuotas-*` / `home-*` / `producto-*` y resultados `seo-*` se suben como artefactos `seo-paginas-*`, incluso en verde. Su estado y el enlace del run se actualizan en el PR: una prueba escrita o pendiente no se declara pasada.

Primer run de Actions: [50699993299](https://github.com/EcomRodrii/pilates-saas/actions/runs/50699993299). Detectó una tabla de dos columnas pasada a un componente que requiere tres; se corrige sin modificar el componente compartido. La compilación de la revisión siguiente debe verificarse antes de dar los E2E por pasados.
