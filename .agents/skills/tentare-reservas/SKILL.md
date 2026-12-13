---
name: tentare-reservas
description: Cambios o diagnósticos de reservas, plazas, clases, asistencia, cancelaciones, bonos usados al reservar o flujos de alumnas. Actívala también cuando la ruta afectada pertenezca a reservas, incluso si la petición se clasifica como frontend o pagos.
---

# Reservas de Tentare

1. Combina la intención con los archivos del cambio. Si el flujo toca cobros, RLS o UI, activa también `tentare-pagos`, `tentare-supabase` o `tentare-frontend`.
2. Abre `docs/agent-knowledge/INDEX.md` y lee todas las secciones etiquetadas `reservas` que correspondan a la función concreta; sigue sus enlaces al código y migraciones actuales.
3. Identifica el camino completo (entrada, regla de dominio, escritura transaccional, lectura, mensajes y reintentos). No asumas que una UI, un mock o un test de éxito prueban el servidor.
4. Verifica los casos de límite y fallo relevantes con los tests que ya existen. Para acceso entre estudios, usa tests SQL/RLS reales en CI.
5. Si falta un caso, añade una regresión determinista junto a la suite que lo ejecuta. No registres “resuelto” hasta ejecutar el test.
