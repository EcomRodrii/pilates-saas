<!-- content-sha256: bedc1c49b824c07b4549c8c4080537dbcad1eb80449be612b6dc3b1caa2d3f4f; original lines: 1948-1969 -->
## Qué se descartó deliberadamente de ECC (github.com/affaan-m/ECC) y por qué

ECC es un plugin de marketplace multi-lenguaje (Go/Java/Perl incluido) y multi-harness
(Claude Code, Codex, Cursor, Gemini, Zed, Copilot...) con 67 agentes, 281 skills y 94
comandos legacy pensado para instalarse tal cual en cualquier proyecto. Para Tentare
(un único stack, un único harness, un único dominio) eso es bulto genérico, no valor:

- **No se instaló el plugin** (`/plugin install ecc@ecc`) — habría traído 67 agentes y 281
  skills que en su inmensa mayoría no aplican a este stack.
- **No se trajo AgentShield** (escáner de seguridad genérico de ECC) — el skill
  `/security-review` ya instalado cubre ese hueco sin duplicar herramienta.
- **No se trajeron los 94 comandos legacy ni soporte multi-lenguaje/multi-harness** — este
  repo es Next.js/TypeScript exclusivamente sobre Claude Code.
- **No se añadieron hooks de enforcement** (bloquear commits sin test, etc.) — quedó fuera
  de este cambio por fricción/riesgo; si se quiere en el futuro, es una decisión aparte a
  confirmar explícitamente, no algo que se activó por defecto aquí.

Lo que sí se tomó de la idea de ECC: agentes especializados con propósito muy concreto,
reglas siempre cargadas, y un loop de calidad disciplinado — construido nativamente con lo
que Claude Code ya soporta en este proyecto, sin dependencias externas nuevas.
<!-- END:tentare-development-os -->

<!-- verified-notes -->
