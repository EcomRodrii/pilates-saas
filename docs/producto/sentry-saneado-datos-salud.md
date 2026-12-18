# Sentry y datos de salud: qué cubre el saneado

Estado a 18-dic-2026. Revisado leyendo el código; no probado con datos reales ni contra un Sentry real.

## Qué cubre

- **Por nombre de clave** (`lib/sentry-scrub.ts`, `CLAVES_SENSIBLES`): en `extra`, `contexts`, `tags`, migas y anidados, el valor de claves como `condiciones`, `fichaClinica`, `lesiones`, `medicacion`, `alergias`, `embarazo`, `restricciones`, `molestias`, `dolor`, `notasProgreso`, `salud`… se sustituye por `[Filtrado]`.
- **Valores de fila en errores de Postgres** (`lib/errores-valores-fila.ts`): `details` de un error de PostgREST puede traer la fila entera (`Failing row contains (...)`, `Key (col)=(valor)`) y `message` el valor que no se pudo interpretar (`invalid input syntax for type date: "..."`). Se conservan código y nombres de columna y se quitan los valores. Aplicado en:
  - `reportDbError` (`lib/supabase-data.ts`): consola (alimenta las migas de Sentry) y captura a Sentry. Antes enviaba `JSON.stringify(error)` con `details`.
  - `detalle()` (`lib/errores-servidor-aviso.ts`): log del servidor y Sentry de `errorInterno`.
- Siguen aplicándose el resto de reglas: email, IBAN, NIF/NIE/CIF, móvil, JWT y claves.

## Qué NO cubre

- **Texto libre de salud** dentro de un mensaje de error o una cadena cualquiera: no hay forma fiable de reconocerlo. La defensa es no interpolar datos de salud en mensajes, `captureException` ni `console.*` (en la revisión no se encontró ningún caso en las rutas de fichas clínicas, notas de instructora ni IA).
- **Claves con otro nombre**: si un dato de salud viaja en un campo que no está en la lista (p. ej. `etiqueta`, `zona`, `descripcion`), sale tal cual. `etiqueta`, `zona` y `severidad` no se incluyeron a propósito: son nombres genéricos que se usan en otros contextos.
- **Errores `Error` corrientes lanzados por otros módulos**: pasan con su mensaje (solo con las reglas de regex).
- **Errores de servidor con `causa instanceof Error`** en `capturaParaSentry`: se envía el `Error` original.
- **Respuesta `raw` de la IA** (`ficha-clinica-socio` devuelve `raw` al navegador si el JSON es inválido): no va a Sentry, pero sí al cliente; no revisado en profundidad.
- **Navegador**: no se ha probado el flujo en un navegador real.

## Revisión de puntos concretos (solo lectura, 18-dic-2026)

Revisados: rutas `app/api/ai/ficha-clinica-*`, `instructor-note`, `app/api/v1/notas`, `lib/portal-instructora/*`, escrituras de `condiciones_salud`, `notas_progreso` y `respuestas_sesion` en `lib/supabase-data.ts`, `components/socios/modal-nota-voz.tsx` (su `captureMessage` solo lleva una etiqueta fija).
Único punto concreto encontrado: el camino de errores de base de datos descrito arriba. Corregido en origen.
