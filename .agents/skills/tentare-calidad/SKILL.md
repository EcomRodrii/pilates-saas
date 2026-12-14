---
name: tentare-calidad
description: Diagnóstico de bugs, arquitectura, refactors, rendimiento, diseño de pruebas, CI/CD o cierre de una implementación de Tentare. Actívala para tareas no triviales y para cambios en scripts/workflows.
---

# Análisis y verificación

1. Antes de editar, comprueba Git, reproduce o acota el fallo y busca el patrón existente. Para cambios conectados, verifica dependencias; no reescribas módulos grandes sin evidencia.
2. Selecciona secciones `calidad` y cualquier dominio del índice. Para un módulo muy conectado, comprueba `command -v graphify`; reutiliza `graphify-out/` solo si `GRAPH_REPORT.md` identifica el HEAD actual. Si falta o está obsoleto y el mapa aporta valor, genera el grafo local sin etiquetado LLM (`graphify update . --no-cluster`) y consulta solo la parte pertinente. No ejecutes `graphify install` ni generes el grafo para cambios aislados.
   Antes de proponer una extracción grande, consulta decisiones actuales en `docs/TENTARE-OS-ARQUITECTURA-OPERATIVA.md`, `docs/FEATURE-FREEZE-2026-07.md` y los tests/código; no toques módulos congelados ni dividas `fetchAllStudioData` sin autorización explícita.
   Para localizar responsabilidades, consulta bajo demanda
   `docs/architecture/mapa-funcional.md` y, si necesitas más detalle,
   `docs/architecture/mapa-lib.md`. Son inventarios orientativos;
   contrasta siempre con el código y las decisiones vigentes.

   Para analizar dependientes de un archivo TypeScript concreto, ejecuta
   `node scripts/dependency-graph.mjs ruta/al/archivo.ts` desde la raíz.
   Es un grafo estático de imports, no una prueba de impacto funcional.
   No sustituye Graphify, los tests ni la revisión de SQL/RLS.
   No ejecutes el analizador para cambios triviales ni en cada hook.

3. Ejecuta la comprobación mínima que cubre el cambio y los gates completos si el riesgo o el alcance lo requieren. Conserva logs diagnósticos cuando un filtro los oculte.
4. Al aprender de un bug, prioriza la regresión ejecutable. Actualiza la sección existente solo con una regla no derivable del código/test, incluyendo vigencia y evidencia.
5. Usa subagentes solo para tareas independientes; el contexto transferido y las rondas adicionales cuentan como coste.
6. RTK y Context Mode no están instalados aquí. RTK ha mostrado reducciones de bytes que ocultan resultados; no lo uses para búsquedas/diffs diagnósticos sin comprobar la salida completa. Context Mode añade runtime y superficie de hooks; no lo instales. Reevalúalos solo con una comparación completa de tareas, no por el porcentaje de salida.
7. Para cerrar una funcionalidad, verifica los casos normales, límites y errores, permisos/roles que aplican y viewports pertinentes. El test unitario no sustituye E2E, SQL/RLS ni una inspección visual cuando esos riesgos existen.
