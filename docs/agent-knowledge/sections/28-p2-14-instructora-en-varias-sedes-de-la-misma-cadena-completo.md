<!-- content-sha256: 9c6b525f649ce7f05dc7efbd0c5156cbe2a303495bd712166b7feccca700d2d2; original lines: 1151-1211 -->
## P2-14 — instructora en varias sedes de la misma cadena (completo)

Petición explícita: una instructora debe poder trabajar en varias sedes de
la misma cadena, con horario/disponibilidad/permisos **distintos por
sede**, diseñado desde el principio (no una tabla puente añadida después).

**Decisión central**: formalizar filas múltiples en `instructores` (una
fila = una persona en una sede, con su propio rol/tarifa/disponibilidad) en
vez de una tabla puente `instructor_sedes` nueva. El código YA trataba esto
como modelo real en cuatro sitios antes de tocar nada:
`mis_estudios()` lista TODAS las sedes de un `auth_user_id` sin `LIMIT 1`;
`current_studio_id()` hace `ORDER BY studio_id LIMIT 1` con un comentario
propio que dice "porque ahora es un caso central con cadenas, no ya raro";
`resolverInstructorId` (`mi-disponibilidad`) documentaba el riesgo de
"ficha duplicada" como conocido; `instructor_tarifas` (PR #562) ya daba
tarifas independientes por sede por construcción, sin haberlo diseñado a
propósito. Faltaba solo la garantía de integridad.

`UNIQUE (auth_user_id, studio_id)` en `instructores` (migr
`20260731003736`) — verificado en prod ANTES de escribir la migración que
no había duplicados reales, así que no hizo falta limpieza previa.

Piezas:
- **Fix de `guardarDisponibilidad`** (`lib/sustituciones/disponibilidad.ts`):
  el DELETE borraba solo por `instructor_id`, sin `studio_id` — con el
  `UNIQUE` ya no puede cruzar de sede, pero se añadió el filtro como
  defensa en profundidad. Verificado en vivo (`execute_sql`+`ROLLBACK`) que
  el borrado de una sede no toca la disponibilidad de otra.
- **Alta cross-sede** (`app/api/equipo/route.ts`, POST): si la instructora
  ya tiene ficha activa en OTRA sede de la MISMA cadena, se vincula su
  `auth_user_id` directo (sin flujo de invitación/self-claim). La búsqueda
  por email queda SIEMPRE acotada a `cadena_id` resuelto desde
  `sesion.studioId` — nunca abierta a toda la tabla `instructores`.
  Revisado por `tentare-seguridad` antes de mergear (pedido explícito del
  diseño): sin bloqueantes; confirmó que la falta de self-claim en este
  camino es coherente con el resto del alta de equipo (la propietaria ya
  decide unilateralmente sin pedir permiso a la instructora en el flujo
  normal) — el único matiz es de producto (la instructora se entera de la
  sede nueva al verla en su selector, no antes), no de seguridad.
- **`mis_estudios()` gana `rol`**: el rol efectivo por sede (PROPIETARIO si
  es dueña de esa sede, si no el rol de su fila `instructores` en esa
  sede). El selector de sede (`SedeActiva`) lo muestra junto al nombre de
  cada sede — para que no sorprenda un cambio de permisos al cambiar de
  contexto (puede ser MANAGER en una y solo INSTRUCTOR en otra).

⚠️ **Gotcha de grants, otra vez** (van varias veces en este repo):
`mis_estudios()` cambió de firma (gana la columna `rol`) → Postgres crea un
objeto función nuevo con `EXECUTE` por defecto a `PUBLIC` → `REVOKE ...
FROM PUBLIC` + `GRANT` explícito + `has_function_privilege` verificado, sin
excepción. De paso se corrigió un advisor `function_search_path_mutable`
que ya tenía la función original (no relacionado con el cambio de firma,
aprovechado en la misma migración).

**Fuera de alcance, explícito**: herencia "cadena → override sede" para
rol/tarifa/disponibilidad (prematuro, esas reglas no tienen un "default de
cadena" con sentido); sincronizar nombre/avatar/color entre filas de la
misma persona (contradice "permisos diferentes por sede", pedido
explícitamente); vista combinada de ambas sedes a la vez (`sesion_activa`
sigue siendo una sede activa por vez); fusión automática de fichas
duplicadas existentes (ninguna encontrada en prod, no hizo falta).

<!-- verified-notes -->
