# Herramientas del agente: persistencia y optimización de contexto (12-dic-2026)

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
- Exige Node ≥ 24.15 (`engines` y comprobación en `server.mjs`); el contenedor trae Node 22.23. Habría que mantener un segundo runtime en cada sesión.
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
