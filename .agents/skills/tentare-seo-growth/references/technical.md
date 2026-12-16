# Implementación técnica

## Puntos de entrada de Tentare

- `lib/seo/paginas.ts`: registro público, titles, descripciones, relacionadas y fechas reales. Añadir páginas aquí; no mantener otro catálogo.
- `lib/seo/no-indexables.ts` y `app/robots.ts`: rutas privadas y excepciones. No bloquear una URL que necesite ser rastreada para leer su noindex.
- `app/sitemap.ts`: páginas estáticas, ayuda y consultas dinámicas. No inventar lastmod. Mantener el mismo criterio de publicación e indexabilidad de las fichas.
- `/estudios/[slug]` y `/reservar/[slug]`: directorio y reserva. Network está bloqueado intencionalmente. No confundir sus rutas existentes con una autorización para activarlo. Revisar `lib/auth/admin-host.ts` para entender el estado actual y conservarlo. El directorio principal `/estudios` es una superficie distinta.
- Dominio canónico: `LEGAL.url`; no duplicar el origen en helpers nuevos.

## Correcciones

Inspeccionar respuesta HTTP y HTML del servidor, y después Playwright: título, descripción, canonical único, robots efectivo (meta y X-Robots-Tag), H1, enlaces, JSON-LD, OG/Twitter e imágenes. Probar URL inexistente, parámetros y redirecciones. Generar metadata con los mismos datos públicos que el contenido; no heredar el canonical de la home en fichas. Sin traducciones equivalentes no añadir hreflang.

JSON-LD: serializar escapando `<`; entidades con @id estable; Organization y SoftwareApplication solo con datos verificables; FAQPage desde el mismo array de preguntas visibles; BreadcrumbList coherente con los enlaces visibles. Validar sintaxis y tipos en Schema.org y elegibilidad en Rich Results Test cuando aplique. Un JSON parseable no prueba validez semántica.

Sitemap: consultar solo datos públicos y publicación consentida, paginar consultas si pueden superar el límite del servidor, detectar errores de consultas y truncados; no introducir rutas privadas ni URLs con canonical a otro destino. No convertir una incidencia temporal de base de datos en miles de 404 ni borrar silenciosamente todo el directorio.

Rendimiento: medir Chrome DevTools móvil y escritorio, carga fría, CPU/red declaradas. Separar laboratorio de CrUX. Medir interacciones para INP; una carga sin interacción no mide INP. Optimizar el recurso LCP observado, tamaños responsivos, dimensiones/aspect-ratio, precargas y fuentes usadas arriba del pliegue. Evitar RSC/prefetch hacia rutas que redirigen a otro host: usar navegación de documento para esos enlaces. Revisar consola por hidratación y peticiones fallidas.

Validar con tests afectados (registro SEO, directorio, host de admin, API), lint de archivos cambiados, typecheck y build cuando el entorno lo permita. Después probar el render y una muestra de URLs; repetir auditoría solo si hay cambios o incertidumbre nueva.
