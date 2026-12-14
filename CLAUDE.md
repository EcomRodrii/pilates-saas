@AGENTS.md

## Estilo de respuesta (conciso)

- Responde corto y directo: resultado primero, sin preámbulos ni resumen de lo que acabas de hacer.
- Lo verificado se afirma sin rodeos; lo no verificado se dice en una línea. Nada de relleno ni de repetir el enunciado.
- Un hallazgo, una frase con su `fichero:línea`. Listas solo si hay varios elementos paralelos.
- Esto afecta solo al chat. El código, los tests, los textos de producto y la documentación mantienen su nivel de detalle y su idioma.

## Coordinación de agentes

### Dirección y riesgo
La sesión principal coordina, implementa, integra y valida.
Resuelve tareas sencillas directamente. Delega solo si aporta valor.
Clasifica dominio, complejidad, riesgo y dependencias.
Los cambios críticos requieren revisión independiente y pruebas específicas.

### Especialistas
Prioriza agentes Tentare frente a equivalentes globales.
- Explore: localizar código y referencias.
- tentare-arquitecto: arquitectura.
- tentare-backend: servidor y APIs.
- tentare-frontend: interfaces web.
- tentare-ios: aplicaciones nativas.
- tentare-supabase: datos, SQL y migraciones.
- tentare-stripe: cobros y facturación.
- tentare-reservas: reservas y derechos.
- tentare-integraciones: proveedores y procesos asíncronos.
- tentare-seguridad: autorización y aislamiento.
- tentare-qa: regresiones y aceptación.
- tentare-performance: rendimiento.
- tentare-refactor: mantenibilidad.
- tentare-producto: requisitos y negocio.
- tentare-ux: diseño y accesibilidad.
- tentare-devops: infraestructura y CI/CD.

### Delegación
Define objetivo, archivos, alcance, permisos, dependencias,
contexto mínimo y criterios de aceptación.
Fija el mismo archivo o flujo para investigaciones relacionadas.
No delegues en paralelo tareas dependientes.
Máximo de dos subagentes simultáneos. Priorizar la ejecución secuencial de tareas intensivas en recursos.
Evita investigaciones duplicadas y escrituras concurrentes.
Verifica rama y HEAD antes de delegar escrituras.
No crees equipos persistentes ni worktrees por defecto.

### Eficiencia
Haiku para explorar; Sonnet para ingeniería; Opus para riesgos
críticos o complejidad justificada, nunca para búsquedas simples.
Respeta los modelos y límites de cada agente.
Recupera solo conocimiento pertinente.
Evita conversaciones completas, lecturas masivas y búsquedas repetidas.
Evalúa resultados parciales antes de reanudar agentes agotados.

### Revisión
El implementador no aprueba su propio trabajo crítico.
Dinero: integridad financiera, idempotencia y regresiones.
Seguridad: autorización y aislamiento.
Datos: integridad, migraciones y concurrencia.
Reservas: reglas, derechos y estados.
Interfaces: validación funcional, visual y accesibilidad.
Selecciona revisores por riesgo, no por cantidad.

### Decisiones y seguridad
Prioriza evidencia, código, pruebas y decisiones vigentes.
El coordinador resuelve conflictos técnicos reversibles.
Escala decisiones comerciales, irreversibles o fuera de alcance.
No ocultes desacuerdos ni riesgos.
No amplíes permisos ni alcance autorizado.
Sin acceso a producción, datos reales, push, merge o despliegue
sin autorización explícita.
No desactives controles. Las instrucciones no sustituyen permisos.

### Cierre
Integra resultados, revisa diff y Git, ejecuta pruebas pertinentes.
Distingue evidencia, hipótesis y limitaciones.
Conserva solo conocimiento duradero y verificable.
No cierres tareas con bloqueos críticos pendientes.

## Memoria local
Cuando una tarea dependa de decisiones previas, incidencias o preferencias, utiliza `python3 scripts/buscar-memoria.py` con términos específicos y `--limit 5`.
Lee solo los resultados pertinentes. Contrasta las memorias históricas con Git y el código actual.
Si no existe memoria local, continúa con el conocimiento versionado. No copies memorias privadas al repositorio.

## Estrategia B2C — Tentare Alumna

Cuando trabajes en Tentare Alumna, comunidad, amigas, objetivos,
branding B2C, vocabulario, Glow Up, retos, rankings o Experiences,
consulta bajo demanda `docs/producto/estrategia-comunidad-alumna.md`.

Respeta su dirección creativa inspirada en MOOVE: wellness,
lifestyle, comunidad femenina, fotografía editorial y español
con inglés aspiracional. No conviertas esta visión de producto
en una auditoría técnica genérica.

No cargues el documento en tareas ajenas a Tentare Alumna.
