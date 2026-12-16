# Herramientas del agente: persistencia y optimización de contexto (12-dic-2026)

## Reevaluación de recuperación compartida (13-dic-2026)

- El conocimiento versionado tiene una única fuente en `.agents/skills/` e índice trazable en `docs/agent-knowledge/`. Claude descubre las mismas skills mediante puentes en `.claude/skills/`; los agentes Claude delegados referencian estas skills. Codex recibe `AGENTS.md` y recuperación por hooks locales. La carga es por intención y rutas; tareas mixtas forman la unión de dominios.
- Tamaño de archivos de arranque (proxy en bytes, no medición de tokens): Codex pasa de 679 B de `AGENTS.md` a 3.422 B; Claude pasa de 174.685 B combinados (`CLAUDE.md` + `AGENTS.md` + OS completo) a 3.925 B (`CLAUDE.md` + `AGENTS.md`), −97,8 %. Codex añade 2.743 B permanentes para hacer compartido el protocolo y la recuperación; su contexto queda bajo 8 KiB. Las descripciones de skills, sistema y herramientas del cliente quedan fuera de esta cuenta.
- Las comprobaciones de integridad, referencias, rutas puente, presupuesto de contexto y clasificación multi-dominio son tests deterministas en `lib/conocimiento-agentes.test.ts`; no dependen de que el modelo recuerde la regla. SessionStart solo restaura la skill de diseño bloqueada que usa el producto; no distribuye las skills de Tentare por red.
- El hook devuelve rutas de fragmentos concretos para evitar leer el índice entero. En una consulta sintética reserva + Stripe + aislamiento RLS, la carga JSON de resultados midió 4.710 bytes; el `additionalContext` compacto midió 2.643 bytes frente a los 15.542 bytes del índice. Es tamaño en bytes, no tokens; tampoco incluye el contenido de las secciones que el agente decida abrir.
- La A/B encontró que los 73 enlaces relativos del índice omitían `sections/` y estaban rotos. Se corrigieron y el test ahora resuelve cada destino desde la ubicación real del índice.
- La recuperación de herramientas sigue condicional: usa documentación instalada y Context7 para APIs/versiones; comprueba `command -v graphify` y solo construye el grafo si la pregunta requiere rastrear dependencias amplias.
- **Graphify 0.9.11, medición local:** `graphify update . --no-cluster` procesó 6.990 ficheros en 99,68 s y produjo 37.362 nodos y 123.098 aristas (51 MB). No hizo clustering ni llamadas a Gemini. Es útil para una pregunta arquitectónica conectada; para una edición local impone un coste desproporcionado. La salida generada se elimina y no se versiona. El grafo no recibió evaluación semántica, así que los recuentos prueban extracción, no calidad de recuperación.
- **RTK y Context Mode:** no están instalados en el entorno (`command -v` sin resultado). No se instalan. La evidencia histórica sobre RTK mide bytes de salida de comandos, no coste total de sesiones, y muestra truncamientos; Context Mode no se pudo medir con el Node disponible. No se declaran ahorros de tokens demostrados.
- **A/B de recuperación, Codex CLI 0.177.1:** dos sesiones efímeras limpias, misma pregunta multi-dominio y cuatro llamadas de lectura en cada fixture. El anterior consumió 128.739 tokens de entrada/1.751 de salida; el nuevo, 125.198/1.825 (−2,8 % de entrada, +4,2 % de salida). Las salidas acumuladas de las herramientas bajaron de 208.852 a 59.647 caracteres (−71,4 %). El nuevo leyó cuatro skills de dominio y las secciones pertinentes; el anterior buscó en el OS completo. Ambos propusieron riesgos/pruebas similares; el resultado nuevo citó fuentes del índice con precisión tras corregir enlaces rotos detectados por la propia comparación. Los fixtures incluían instrucciones y conocimiento, no el código de aplicación, así que no prueban exactitud de entry points ni gates reales. El CLI ejecutó el clasificador como lectura; no activamos sus hooks en el fixture temporal porque requería confiar una configuración local y no se guardó esa confianza. La cifra de tokens incluye el contexto del runtime y es una sola tarea, no una garantía de ahorro general.
- **Claude Code:** la sesión limpia devolvió `Not logged in · Please run /login`; su A/B de modelo/skills no se pudo completar. Los tests deterministas cubren clasificación y formato de hooks para ambos clientes, no sustituyen esta prueba de activación en ejecución.
- **Aclaración de tokens y coste de hooks (13-dic-2026):** los 125.198 tokens de entrada de la A/B anterior son `turn.completed.usage` acumulado durante las llamadas del turno (razonamiento + herramientas), no 125K de contexto único; 102.784 eran cacheados y están incluidos en esa cifra, quedan 22.414 no cacheados. El registro efímero no conservó la separación por petición, por lo que no se puede atribuir cada token a instrucciones, salida de herramientas o prompt por llamada. En dos invocaciones limpias sin herramientas ni lectura de archivos, con el mismo prompt trivial, el fixture anterior midió 14.665 de entrada / 11.392 cacheados y el nuevo 15.244 / 11.392: +579 de entrada no cacheada, proxy de la instrucción y descubrimiento de skills del proyecto en esa configuración. Es una muestra de una petición, no explica el total acumulado ni mide instrucciones internas privadas del runtime. Los hooks no se ejecutaron en esa comparación.
- **Uso efectivo y límite de hook:** en la A/B de cuatro lecturas, Codex abrió efectivamente cuatro skills y secciones seleccionadas; esto demuestra lectura por el agente, no ejecución automática del hook del proyecto. El CLI rechazó la configuración local como no confiable. Los tests ejecutan el clasificador y validan payloads, pero no equivalen a activación del hook en Codex o Claude. Claude sigue bloqueado por falta de login. PreToolUse ahora aporta solo una línea de dominios (menos de 200 bytes en el escenario multidominio medido), no vuelve a repetir rutas de fragmentos y verificaciones en cada edición; UserPromptSubmit conserva las instrucciones completas una vez por petición. No hay telemetría de coste real por hook activado.
- **Cobertura completa de fragmentos/dependencias:** los tests llaman al clasificador para los siete dominios y verifican que cada uno de los 56 fragmentos aparece al menos en una recuperación. Las tres convenciones globales solo se añaden al haber dominio. La revisión detectó cuatro fragmentos etiquetados solo `core`; los sustantivos se reetiquetaron con sus dominios y los tres primeros quedaron como convenciones globales. El clasificador sigue imports locales/alias `@/` hasta dos saltos (máximo 40 archivos) para descubrir dependencias indirectas. Ejemplo reproducido: `app/api/reservas/crear/route.ts` recupera reservas, frontend, integraciones y Supabase por los imports de `lib/db`. No sigue paquetes externos, imports dinámicos construidos ni profundidad mayor de dos; para grafos amplios hace falta una búsqueda/skill explícita.
- **Evaluación cognitiva:** la A/B multi-dominio anterior midió ambas salidas: la nueva apuntó a fuentes del índice con enlaces válidos y propuso riesgos/pruebas similares; el fixture no contenía código de producto, de modo que no prueba un diagnóstico, diseño, parche y reparación reales en la aplicación. La recuperación determinista ahora tiene pruebas para ambigüedad con rutas, selección multi-dominio e imports indirectos. No se simula ni declara calidad de implementación real sin una sesión autenticada que pueda leer/editar y ejecutar tareas representativas. Continuidad entre worktrees es verificable para conocimiento versionado; compaction y hooks de arranque no se han observado en runtime porque falta autorización del proyecto.
- **Compatibilidad y límites:** Codex exige que el usuario revise/confíe los hooks del proyecto antes de activarlos; no se ha cambiado confianza/configuración global. Los hooks son locales y recuperan sugerencias de secciones/skills, pero no pueden obligar al modelo a leer un archivo que ignore. Las verificaciones críticas permanecen en CI/tests.
- **Codex CLI 0.177.4 en worktrees (13-dic-2026):** no basta con que el worktree actual contenga `.codex/hooks.json` ni con que el proyecto figure como trusted. El [código de carga de configuración en v0.177.4](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/config/src/loader/worktree_hooks_tests.rs#L71-L157) prueba que el descubrimiento de hooks de un worktree Git enlazado usa la carpeta `.codex` correspondiente del checkout principal. En esta máquina, `dev/o` (checkout principal, rama `main`) no tiene `.codex/hooks.json`; el audit worktree sí. Por tanto Codex descubre 0 hooks en el worktree enlazado; un clon normal del mismo commit tiene su propio checkout raíz y encuentra los tres. La prueba `codex exec --ephemeral --json --sandbox read-only -C .../dev/o-agent-infra-audit 'Respuesta exacta: OK. No uses herramientas.'` finalizó en 0, pero el transcript JSONL solo mostró prompt/respuesta/usage y no evidencia de inyección. Trust del proyecto no equivale a aprobación de cada definición: la configuración local de Codex almacena la confianza de cada hook por ruta y hash de `hooks.json`.
- **Ejecución de eventos vs presencia:** el esquema usado está documentado: `UserPromptSubmit` entrega `prompt` y admite `hookSpecificOutput.additionalContext`; `PreToolUse` entrega `tool_input.command` para `apply_patch` y admite `additionalContext`; `SessionStart` usa matcher por `source` (`startup`, `resume`, `clear`, `compact`, `fork`). Ejecuté los tres handlers locales con sus argumentos de la config: SessionStart restaurador terminó con código 0 sin salida; UserPromptSubmit devolvió el JSON del evento y 11 rutas de secciones para “Reglas de reservas y cancelaciones”; PreToolUse devolvió el JSON del evento y dominios por un patch de ruta. Esto verifica programas/contratos, no un dispatch real. En `codex exec --json` el stream observado solo contiene eventos de respuesta y usage; no expone el prompt de modelo completo, así que ausencia de texto en ese JSONL por sí sola no prueba ausencia de inyección. Aquí la ausencia sí tiene una causa independiente y reproducible: el loader de worktree eligió el checkout principal, que carece de definiciones. Hasta que `.codex/hooks.json` esté presente en el checkout principal que usa Codex, la alternativa segura en worktrees es ejecutar manualmente `node scripts/agent-context.mjs --prompt '…' --path …` y abrir las secciones que lista; para comprobar automatismo, usar un clon normal del commit de auditoría o, tras integrar la configuración, abrir `/hooks` desde el checkout principal, revisar/confiar cada hook y verificar en una sesión nueva. No copiar hooks ni cambiar `CODEX_HOME`/`config.toml` global como workaround.
- **Gates del repositorio:** `npm test` (13.259 OK, 31 omitidos), `npm run typecheck` y `npm run lint` pasan. `npm run build:e2e` compiló correctamente y completó prerender con `NODE_OPTIONS=--max-old-space-size=8192`; el primer intento sin ese límite agotó el heap predeterminado de Next durante TypeScript. La salida advierte una API Sentry deprecada (`withSentryConfig`), sin fallar el build.
- Aprendizaje continuo: actualizar la sección de conocimiento existente solo bajo `<!-- verified-notes -->`, con fecha y evidencia; corregir el origen de una regla derivable cuando sea posible. `sections.json` sella el OS original y evita que las notas cambien esos bytes. El límite automático actual protege únicamente los archivos de arranque (menos de 8 KiB), no el crecimiento futuro de cada skill.

Estado: **skills externas, restauración automática y estilo conciso = en uso. Context Mode y RTK = descartados por ahora.**

## Skills externas (`.claude/skills/`, fuera de Git a propósito)
- Versiones fijadas en `skills-lock.json` (repo + commit). Lo auditado, fichero a fichero, en `.claude/skills-externas.sha256` (solo hashes).
- `scripts/restaurar-skills.mjs` las restaura en un contenedor nuevo desde `.claude/hooks/session-start.sh` (SessionStart):
  - Si ya están y cuadran con el manifiesto, no toca la red (≈50 ms).
  - Si no, `git fetch` del commit EXACTO, y solo instala si el commit es el esperado y cada fichero cuadra. Un fichero distinto, sobrante, un enlace simbólico o un commit del lock sin sellar aborta esa skill sin instalar nada.
  - No ejecuta nada de las skills. Avisa de carpetas en `.claude/skills/` que no estén auditadas ni versionadas.
  - Una skill no se actualiza sola: se audita la versión nueva, se sube el commit del lock y se regenera el manifiesto (`node scripts/restaurar-skills.mjs --generar-manifiesto`) en el mismo commit. `lib/skills-restauracion.test.ts` falla si lock y manifiesto se separan.
- `context7` sí está versionada y no pasa por aquí.

## Estilo conciso (sustituye a Caveman)
Apartado «Estilo de respuesta» de `CLAUDE.md`. Cero dependencias; solo afecta al chat.

## Context Mode (mksglu/context-mode v2.2.16, `6e99fe8`) — descartado
- Exigía Node ≥ 24.15 (`engines` y comprobación en `server.mjs`) en la auditoría anterior, cuyo entorno usaba Node 22.23. Esta validación usó Node 26.0.0; Context Mode sigue sin instalarse, así que no se volvió a evaluar ni medir. No se instala dentro de esta autorización.
- Se distribuye como bundle minificado de 2,2 MB (`server.mjs`): no es auditable de forma razonable; la alternativa, compilar desde fuente, exige instalar sus dependencias npm.
- Sus hooks interceptan Read, Bash y WebFetch, y `ctx_execute` ejecuta código con los permisos del usuario. Demasiada superficie para una mejora no medida aquí.
- Licencia Elastic-2.0 (uso interno gratuito, no OSS) y la propia documentación promociona un servicio de pago («Gateway») que no usamos.
- Sin Node 24 no se pudo medir su ahorro; los números del proyecto son suyos, no de Tentare.

## RTK (rtk-ai/rtk v1.3.0, `b3693b4`) — descartado por ahora
Auditado y compilado con `cargo build --release --locked` (4 min, Rust 1.97): núcleo Apache-2.0, telemetría apagada de serie y con consentimiento explícito, sin llamadas de red en el uso normal (`ureq` solo en telemetría, descargas y su demonio opcional `llm-proxy`, que no se usa). Seguridad aceptable. Lo que lo descarta es la **fidelidad**:

| Comando (repo real) | Salida cruda | Con RTK | Menos |
|---|---:|---:|---:|
| `ls -la lib` | 40.657 B | 789 B | 98 % |
| `grep -rn recibo lib` (5.797 líneas, 443 ficheros) | 733.168 B | 21.913 B | 97 % |
| `find lib -name '*.test.ts'` | 48.372 B | 1.414 B | 97 % |
| `git diff HEAD~5` | 62.912 B | 34.627 B | 44 % |
| `git log -n 40` | 13.556 B | 7.718 B | 43 % |
| `git status`, `git show`, `node --test`, `cat` | — | — | 0–24 % |

Medido solo en bytes de salida de herramienta (≈ contexto), no en consumo total de tokens: no se hizo la prueba A/B de sesiones completas. El ahorro grande viene de ocultar resultados (`+414 more files [+5565 hidden]`; `ls` sin tamaños ni fechas; un hunk de 24 menos en un diff). Este repo decide cosas con `grep` («no declares nada huérfano con un grep parcial»), y un resultado recortado empuja a conclusiones falsas o a pedir `rtk recall` en turnos extra. Reabrir si: el hook se limita a comandos sin pérdida de información, o hay una A/B de sesiones completas que muestre ahorro neto sin más turnos.

## Optimización de Claude Code — 13 diciembre 2026

### Cambios
- 16 agentes especializados: 1 Haiku, 11 Sonnet y 4 Opus.
- Máximo de dos subagentes simultáneos como instrucción operativa.
- Recuperación condicional compacta exclusiva de Claude.
- Buscador local de memorias bajo demanda, sin servicios externos.
- Memorias privadas conservadas fuera del repositorio.

### Resultados medidos
- Contexto permanente estimado: 54.900 a 46.600 tokens.
- Memoria cargada: 11.500 a 3.800 tokens.
- Índice local de memoria: reducción del 88,69 %.
- Salida del hook de intención: reducción del 87,5 % en cinco consultas de prueba.
- 13 pruebas de infraestructura y 8 del buscador superadas.

### Limitaciones
- No se ha demostrado el ahorro efectivo de cuota.
- Validación autónoma del buscador pendiente por límite semanal.
- La búsqueda es léxica, no semántica.
- Las memorias históricas deben contrastarse con el código actual.
- El límite de agentes no constituye una restricción del runtime.
- Los cambios locales de plugins, MCP y memoria no forman parte del commit.
- El comportamiento de los hooks de Codex permanece intacto.
