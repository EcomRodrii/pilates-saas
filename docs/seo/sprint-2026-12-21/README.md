# Primera tanda de crecimiento: cuatro semanas

Base: `main` 8d965320b, capturada el 21-12-2026. Rama independiente `codex/seo-growth-sprint-1`. Este PR es una propuesta para revisión: no publica la web, no solicita indexación, no contacta a terceros ni activa servicios.

## Qué se reutiliza y qué añade esta tanda

Revisados los cambios fusionados #3212 y #3215. Ya están las ventajas de la home, condiciones de clases fijas y recuperaciones, respuestas de producto y las cinco páginas de control horario, TPV/caja, citas, cierre de año y clase de prueba. Este PR **no repite esas páginas ni su rediseño**. Las 22 guías de funcionalidades actuales se conservan.

El hueco elegido está en dos artículos existentes de intención de compra:

| URL | Evidencia propia, España | Mejora nueva |
|---|---|---|
| `/recursos/mejor-software-para-estudios-de-pilates` | 467 impresiones, 0 clics, posición media 56,50. Con URL exacta: `software para pilates`, 113 impresiones / 0 clics / 71,23; `software pilates`, 59 / 0 / 61,37. | Entrada por operativa y enlaces de decisión; guión personalizado con cinco pruebas, observaciones y descarga Markdown con fuentes. Título y descripción explican ese recurso. La tabla de proveedores sigue antes de la herramienta. |
| `/recursos/software-pilates-gratis` | 276 impresiones, 0 clics, posición media 39,85. Con URL exacta: `software para pilates`, 61 / 0 / 21,15; `gestión pilates con app`, 23 / 0 / 21,74; `app gratuita para reservar clases`, 11 impresiones / 0 clics. | Respuesta centrada en límites; comprobador del umbral de reservas, condiciones compartidas con precios y enlace al guión de elección. Sin duplicar el guión completo en ambas páginas. |

Las dos URLs reciben consultas compartidas: ahora hay cruce consulta×página real, no una inferencia desde tablas marginales. Eso no prueba canibalización perjudicial. Se conservan ambas, con canonical propio y propósito distinto: elegir entre programas frente a valorar opciones gratuitas. No hay redirecciones ni páginas nuevas.

La acción es una hipótesis de mejora de utilidad, descubrimiento y conversión. Posiciones medias de 20–70 no permiten prometer una subida rápida de CTR. No se asignan volúmenes de mercado, tráfico de competidores ni clics futuros.

## Base de medición: qué se obtuvo hoy

Sesión de Search Console de `sc-domain:tentare.app` ya autorizada, solo lectura. Se reexportó el informe con filtro **España**, Web basada en texto y 28 días, más dos exports con **URL exacta**. La última ventana completa sigue siendo **22-11 a 19-12-2026**: es anterior a las fusiones; no hay una mejora posterior medida todavía.

Propiedad: 129 clics / 6.162 impresiones / CTR 2,09 % / posición media 16,15. Dispositivos: ordenador 65 clics y 3.042 impresiones; móvil 63 / 3.072; tablet 1 / 48. Los exports originales quedan fuera del repositorio público. [gsc-baseline.json](gsc-baseline.json) conserva hashes, filtros, periodo, filas pertinentes y cobertura. Los datos no se presentan como una revisión de volumen de Semrush ni como respuestas de IA.

La comparación anterior (25-10 a 21-11) ya está en `../2026-12-21/google-search-console.json`: 170 clics / 6.723 impresiones. Se reutiliza con su procedencia; no se vuelve a contar como otro experimento. Las consultas visibles no cubren todos los clics agregados: no restamos las de marca para inventar un total sin marca. Los conteos de impresiones por página tampoco son personas únicas.

### Reproducir la extracción

Con los ZIP de GSC en español, almacenados fuera del repositorio:

```sh
python3 scripts/seo/resumen-sprint-gsc.py --site /ruta/propiedad.zip --page /ruta/guia-eleccion.zip --page /ruta/guia-gratis.zip --output /tmp/gsc-sprint.json
```

El script exige España, un filtro de página por export y el mismo periodo. No usa APIs, cookies ni credenciales. El conjunto de consultas de propiedad se limita a una lista comercial explícita; en las páginas se filtra por términos relevantes y se excluyen cadenas con correo o identificadores numéricos largos; informa cuántas retiene. Conserva las erratas originales de las consultas. Para una comparación interanual falta el mismo export de 28 días del año anterior, si existe cobertura.

## Qué hace la herramienta y qué no se ha medido

El guión se adapta a Reformer, yoga o barre, bono o cuota y necesidad de clase fija. Incluye aforo, saldo/recuperación, lista de espera, cobros simulados y experiencia móvil. Cada caso enlaza reglas públicas de Tentare. Empieza en «Sin probar» y el visitante registra su observación; no hay notas automáticas a competidores ni resultados de clientes inventados. La descarga solo incluye el perfil y las observaciones activas y no solicita email.

El comprobador gratuito compara un entero declarado con `GRATIS_RESERVAS_MES`, derivado de las reglas vigentes; las condiciones salen de `CONDICIONES_FOUNDING_PUBLICAS`. El límite es inclusivo, de los últimos 30 días y suma estudios gratis del mismo titular. No autentica ni declara el estado real de una cuenta, calcula comisiones o modifica suscripciones. Los cobros de Stripe tienen coste de procesamiento separado. No se cambia ningún precio, derecho de plan ni lógica de reservas.

Es un **protocolo original de evaluación**, no una grabación de una demo ya ejecutada ni un estudio de ahorro. Los precios de terceros mantienen sus fuentes y fechas anteriores: la actualización de esta tanda no se presenta como una revisión nueva de esas tarifas. Se conservan las afirmaciones Nº1 existentes por decisión del propietario.

## Las cuatro semanas y sus entregables

Las semanas editoriales se cuentan desde esta entrega; las mediciones de efecto empiezan en D0, el día de un eventual despliegue autorizado. No fijamos una fecha de publicación ni hacemos cambios en producción.

| Semana | Trabajo y entregable | Estado / condición de salida |
|---|---|---|
| 1 — 21 a 27 diciembre | Base GSC con consultas por URL; dos guías mejoradas; dos herramientas; tests y capturas; propuestas revisables en PR. | Implementado en esta rama. Publicación pendiente de permiso. |
| 2 — 28 diciembre a 3 enero | Ejecutar la demo de cinco martes en entorno aislado con fixtures: preparar cuota, clase fija, cancelación, recuperación y oferta de espera. Grabar móvil/escritorio y comprobar el resultado frente al código. | Guión de grabación preparado en `materiales-semana-2.md`. La ejecución y grabación no se declaran realizadas en este PR. |
| 3 — 4 a 10 enero | Preparar evidencia original y paquete de distribución: método de un caso consentido o actualización del estudio propio de precios; derivar vídeo/artículo/clips del material verificado. Revisar URLs exactas de menciones existentes. | Método y borradores preparados en el mismo documento. Sin contactar, publicar ni usar datos reales sin permiso. Revisar tarifas oficiales antes de actualizar la tabla de 13 programas. |
| 4 — 11 a 17 enero | Repetir exports con idénticos filtros, revisar indexación/canonical de las dos rutas y repetir la muestra fija de preguntas IA existente con superficie/país/modelo declarados. | Plantilla `seguimiento.json`; no ejecutar una automatización de cuenta ni prometer resultados futuros. Si no hay D0 autorizado, medir preparación/cobertura, no efecto de cambios inéditos. |

### Qué se revisará cada semana

- **Google España, propiedad:** impresiones, clics, CTR y posición media con ventana y dispositivo. Separar marca de consultas de compra entre filas disponibles, conservando el desconocido por anonimización.
- **Las dos URLs:** consultas compartidas/exclusivas, impresiones, clics y canonical elegido. No fusionarlas por compartir una palabra ni comparar una sola jornada.
- **Negocio:** registros y estudios activados procedentes de estas rutas cuando exista atribución consentida. Aquí no se han consultado datos privados de alumnos ni cifras de alta: se dejan como `null`, no cero. No se introduce seguimiento nuevo ni captura de respuestas del formulario.
- **IA:** menciones, recomendaciones y enlaces por proveedor, separados de Google. Reusar las 20 consultas guardadas, con muestra repetida y límites de país; no convertir la frecuencia en ranking orgánico.

2.000 impresiones diarias sigue siendo un hito de negocio a validar, aproximadamente nueve veces la media de esta ventana. No es una previsión de cuatro semanas. Hay que medir la demanda de compra española y la contribución de contenidos de reconocimiento. Las fiestas de diciembre/enero y la ventana previa a despliegue impiden atribuir variaciones simples al PR.

## Validación reproducible

Checks de HTTP antes del cambio: [http-before.json](http-before.json), ambas rutas 200 e indexables. E2E nuevos verifican HTML inicial sin JS, canonical/sitemap, personalización del guión, descarga real, inclusión de observaciones, límite exacto y valor inválido, y anchura a 390/1440 px. Capturas/checks se guardan en la carpeta de evidencia que **ya añadió Claude Code**, reutilizando el artefacto `seo-paginas-*` de Actions.

Local: solo tests focalizados y lint de archivos tocados, con dependencias ya instaladas enlazadas del checkout principal; sin instalación, build, typecheck completo ni Playwright en el Mac. Los gates completos y E2E se ejecutan en GitHub Actions y sus resultados se reflejan en el PR. Una prueba escrita todavía no equivale a una prueba pasada.
