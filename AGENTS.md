<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Trabajo en Tentare

- Ajusta la profundidad al riesgo: cambios locales, reversibles y de bajo impacto requieren una comprobación focalizada; dinero, seguridad, datos, migraciones o varios dominios exigen seguir flujos y dependencias de extremo a extremo.
- Antes de editar, entiende el estado de Git, los puntos de entrada, quién escribe/lee los datos y qué pruebas protegen el flujo. Busca primero la causa raíz y el patrón existente.
- Si una propuesta del usuario contradice el código, las pruebas o una decisión vigente, explica la evidencia y ofrece la alternativa de menor riesgo. Compara opciones cuando cambien seguridad, datos, compatibilidad o coste de mantenimiento.
- Decide por tu cuenta elecciones técnicas reversibles dentro del alcance autorizado. No alteres producción, datos, dependencias o alcance no autorizado.
- No declares que algo funciona por haber escrito un test o una instrucción: informa qué se ejecutó y qué resultado dio. Distingue evidencia, hipótesis y desconocidos.
- Optimiza el resultado completo por contexto consumido: busca símbolos y fragmentos, filtra salidas grandes sin ocultar el error necesario y evita cargar conocimiento que no corresponda.

## Recuperación obligatoria por tarea

- Combina la intención pedida, las rutas previstas o modificadas y sus dependencias. Clasifica cada dimensión; las tareas multi-dominio recuperan la unión de todas, no solo el dominio principal.
- Para conocimiento Tentare, combina las skills `tentare-*` y las secciones que indiquen intención/rutas; el índice `docs/agent-knowledge/INDEX.md` es el respaldo para huecos. El clasificador local es `node scripts/agent-context.mjs --help`.
- Las skills contienen procedimientos breves; la fuente detallada y versionada son los módulos enlazados desde el índice. No cargues el OS completo.
- Antes de cerrar, ejecuta las verificaciones aplicables y los tests ya definidos por CI. Las garantías críticas de permisos, RLS, aislamiento, reservas y dinero se demuestran con código y tests de regresión, no con esta lista.

## Conocimiento que se conserva

- Una decisión o error solo se añade bajo `<!-- verified-notes -->` en el módulo existente si no puede deducirse del código o de un test; incluye fecha, estado, evidencia y enlace a su reemplazo si cambia. Actualiza el dato existente en vez de copiarlo a otra memoria.
- Mantén la trazabilidad de `.claude/tentare-os.md` mediante `docs/agent-knowledge/sections.json`; los tests protegen su contenido, referencias y el presupuesto de contexto inicial.
- Usa subagentes solo si el trabajo es separable y el aislamiento aporta más que el coste de coordinación/contexto. No los uses para tareas secuenciales o con estado compartido.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
