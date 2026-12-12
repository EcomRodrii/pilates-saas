---
name: tentare-seo-growth
description: Implementar y medir SEO técnico, contenidos comerciales, GEO, AEO e interoperabilidad para agentes en Tentare (Next.js). Usar para indexación, Schema.org, directorio público y visibilidad orgánica de tentare.app.
---

# Tentare SEO Growth

Trabaja sobre el repositorio y confirma rama, SHA y diferencias con producción antes de corregir. No repitas una auditoría completa si existe evidencia reciente: comprueba lo que cambió y sus dependencias. Lee AGENTS.md y la documentación de la versión instalada de Next.js.

## Elegir el procedimiento

- Metadata, robots, sitemap, rendimiento, Schema.org o directorio: [references/technical.md](references/technical.md).
- Páginas comerciales, respuestas, entidad e interoperabilidad: [references/content.md](references/content.md).
- Search Console, conversiones y visibilidad en IA: [references/measurement.md](references/measurement.md).

Ejecuta `python3 .agents/skills/tentare-seo-growth/scripts/check_seo.py --base https://www.tentare.app --path / --path /precios` para verificar el HTML del servidor, metadata, canonical, robots y JSON-LD. Añade `--sitemap --max-pages 30` para muestrear su sitemap. Produce JSON, sale con código 1 ante errores y 2 ante fallos de ejecución. Si el entorno no tiene certificados raíz configurados, indicar un bundle de confianza existente mediante `SSL_CERT_FILE`; no desactivar TLS. No sustituye una inspección renderizada ni un validador completo de Schema.org. Verifica rutas privadas con `--private-path /login`: deben llevar noindex o exigir autenticación; robots no es control de acceso.

Conservar las afirmaciones «Nº1» existentes por indicación expresa del propietario.

Network está bloqueado intencionalmente por decisión del propietario. No habilitarlo, añadir excepciones de robots, publicarlo en sitemaps ni cambiar su enrutado como parte de una corrección SEO. Conservar su estado previo salvo instrucción explícita de activarlo. Un bloqueo puede ser una decisión de producto, no un fallo técnico.

No inventes capacidades, disponibilidad, precios, reseñas, rankings, métricas ni integraciones. Usa el código y las páginas vigentes como evidencia; distingue implementado, beta y futuro. No prometas citas de IA ni resultados enriquecidos. Publicar una documentación no autoriza a un agente a acceder a datos o escribir en nombre de un estudio.

Entrega cambios ejecutables y comprobados, evidencia de las pruebas, limitaciones y estado de despliegue. Conserva los cambios ajenos.
