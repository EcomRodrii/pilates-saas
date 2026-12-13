#!/bin/bash
# Al arrancar una sesión: deja disponibles las skills externas AUDITADAS.
# Idempotente y rápido: si ya están y cuadran con el manifiesto, no toca la red.
# Si la restauración falla (sin red, o algo no cuadra con lo auditado) AVISA y no
# bloquea la sesión; nunca instala una versión distinta de la auditada.
set -uo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
command -v node >/dev/null 2>&1 && command -v git >/dev/null 2>&1 || { echo "skills externas: faltan node o git, no se restauran" >&2; exit 0; }
node scripts/restaurar-skills.mjs || echo "skills externas: NO se pudieron restaurar (ver arriba). La sesión sigue sin ellas." >&2
exit 0
