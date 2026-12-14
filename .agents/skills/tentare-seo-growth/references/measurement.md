# Medición

Buscar primero acceso autorizado a Search Console mediante conectores o sesión ya existente. Si falta, señalar métricas pendientes: rendimiento por consulta/página/país/dispositivo, marca frente a no marca, cobertura e inspección de URL, sitemap procesado y Core Web Vitals. Los documentos históricos no acreditan acceso actual. No crear verificaciones DNS o enviar solicitudes de indexación masivas por una auditoría.

Comparar 28 días con periodo anterior y, cuando exista, interanual; separar cambios editoriales, estacionales y técnicos. Medir clics, impresiones, CTR y posición con contexto, y conversiones de páginas comerciales por canal cuando haya instrumentación consentida. Una consulta `site:` no cuenta páginas indexadas de forma fiable.

Visibilidad IA: panel pequeño y fijo de preguntas sobre Pilates, reformer, yoga, reservas, bonos, equipo, sedes y alternativas. Registrar fecha, proveedor/modelo, país/idioma, acceso a web, pregunta literal, marca mencionada, URL citada, exactitud y resultado sin mención. Guardar evidencia. Repetir en condiciones comparables: respuestas varían; una mención no es una posición orgánica estable. Distinguir citas, menciones y sesiones de referencia; no atribuir todo tráfico directo a IA. No generar reseñas ni testimonios para aumentar citas.

Fuentes oficiales para verificar cambios de criterio cuando haga falta:
- https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
- https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- https://developers.google.com/search/docs/appearance/structured-data/sd-policies

La atribución de visitas ya existe en `lib/landing/origen-ia.ts` y viaja al alta mediante `paso-al-alta.ts`. Usar hosts o aliases explícitos: que una campaña contenga «chatgpt» o «claude» no demuestra que esa IA haya enviado la visita. UTM es atribución declarada, no prueba de una cita.
