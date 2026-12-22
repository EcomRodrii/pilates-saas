<!-- content-sha256: 527b7b34398900b323546d4b53e981bfed0b268980a363eb46eb0ad151005dd9; original lines: 1212-1326 -->
## El Umbral — mensaje único diario del Decision OS (Fase 1, completa)

Rediseño de producto del Decision OS (varias rondas de exploración con el
usuario: crítica de Centro de Control, el bucle de hábito, el ejercicio del
"mensaje único" con Contrato + 5 puertas, un prototipo navegable) llevado a
código. La idea: en vez de una lista de recomendaciones para revisar, el
sistema decide cada día si hay UNA sola cosa que merezca interrumpir a la
propietaria, lo dice por push, y esa misma frase es lo primero que se ve al
abrir Centro de Control — con la evidencia oculta hasta que se pide.

**Reutiliza el pipeline existente, no lo rehace.** `lib/decision/umbral.ts`
(`elegirMensajeDelDia`) es una fase de arbitraje NUEVA sobre
`CandidataPriorizada[]` (ya calculado por `motor.ts`/`prioridad.ts`) — cinco
puertas puras (decae/necesita criterio humano/novedad/acción clara/impacto
relativo al tamaño del estudio), todas deben pasar. La puerta 2 ("necesita
criterio humano") no reimplementa nada: el llamador (`lib/inngest/decision.ts`)
excluye por `dedupeKey` las candidatas que el piloto automático YA seleccionó
para auto-ejecutarse este mismo ciclo (`autonomia.ts`, preexistente) — si
autonomía está inactiva para ese estudio, la candidata sigue siendo elegible
para el mensaje, no se descarta en falso. El círculo de aprendizaje
(`Seguimiento`) tampoco es motor nuevo: `recomendacion_outcomes` y
`medirOutcomeFn` ya existían de punta a punta (Fase MVP original); esta fase
solo construyó la UI que lo enseña, incluyendo el caso `NEGATIVO` con tono
humilde.

**Persistencia**: tabla nueva `decision_mensajes_dia` (migr `20260731123128`),
`UNIQUE(studio_id, fecha)` — refuerza "nunca dos mensajes el mismo día"
también en el esquema, no solo en la función pura. Columna
`studios.decision_contrato_visto_en` (mismo patrón que
`bienvenida_vista_en`/`onboarding_descartado_en`) para el Contrato, mostrado
una sola vez dentro de Centro de Control (no sustituye el layout entero como
la bienvenida — es una promesa sobre esa pantalla, no sobre el producto).

**Notificación**: evento nuevo `DECISION_MENSAJE_DIA` (categoría `decisiones`,
`canales: ['PUSH']`, audiencia `propietaria`) — deliberadamente sin
EMAIL/WHATSAPP/SMS: un canal más diluiría la promesa de "solo interrumpo
cuando merece la pena". `dedupKey` por `studioId:fecha`, no por `dedupeKey`
de la candidata — refuerza el límite de un push al día también en el motor
de notificaciones.

**UI**: `VeredictoDelDia` es el nuevo elemento principal de Centro de
Control, por encima de `PilotoAutomatico`. Nada de lo que había antes se
borró — toda la pantalla previa (Prioridades/Más situaciones/Mi Equipo/etc.)
sigue existiendo tal cual, detrás de un desplegable "Ver todo el detalle"
colapsado por defecto.

**Fuera de esta Fase 1, documentado a propósito**: calibración adaptativa
real del Umbral a partir del histórico de aceptación/descarte por
propietaria (hoy es una heurística estática de € por socia activa/sede); la
prueba comparativa "no hice ninguna promoción y aun así crecieron los
ingresos" (necesita lógica de comparación de métricas nueva); un resumen
semanal enviado activamente (hoy solo se muestra al abrir la app si la
semana fue silenciosa).

### Fase 2 — el Umbral aprende por estudio (completa)

Cerrado el hueco "calibración adaptativa" de arriba, pedido por el CEO tras
recoger feedback de su co-fundador dev y 6 propietarias reales de que Fase 1
se sentía incompleta. `calibrarUmbral()` (`lib/decision/umbral.ts`) ajusta
las puertas 1 (urgencia) y 5 (impacto) por `tipo` con el historial DECIDIDO
de ESE estudio (90d, mínimo 5 muestras para no calibrar con ruido): tasa de
seguimiento ≥80% → exige un 0.10 menos de urgencia y un 40% menos de
impacto; ≤30% → exige un 0.15 más de urgencia y el doble de impacto; entre
medias, sin cambios (mismo comportamiento que Fase 1). Acotado en ambas
direcciones (urgencia nunca baja de 0.30 ni sube de 0.65) para que una racha
corta no lo desboque.

Dato de origen: `dbCalcularSeguimientoPorTipo` (`lib/decision/db.ts`) cruza
`decision_mensajes_dia` (qué fue alguna vez el mensaje del día) contra
`recomendaciones.estado` — cuenta como "seguida" APROBADA/EJECUTADA, como
"no seguida" RECHAZADA/FALLIDA, y **excluye PENDIENTE** (pospuesta o sin
tocar todavía no es ni sí ni no). Dos consultas, no un join — supabase-js no
cruza dos tablas por id crudo sin una FK-embed declarada.

Wiring en el cron (`lib/inngest/decision.ts`, paso `umbral-mensaje-del-dia`):
el `Map<TipoRecomendacion, TasaSeguimiento>` se construye DENTRO del propio
`step.run`, nunca se devuelve como resultado del step — no aplica el gotcha
ya documentado de Maps serializándose a `{}` en el replay de Inngest (ese
gotcha es sobre lo que un step *devuelve*, no sobre variables locales usadas
dentro de él).

Sin UI nueva — es calibración silenciosa, coherente con "el Umbral nunca se
explica, solo el Contrato se ve". Sin migración — toda la señal ya existía
en tablas previas.

⚠️ **Hallazgo aparte, sin relación con esta feature — CERRADO**: al verificar
`list_migrations` contra `dwqvdycjcffqwfkzapvi` antes de numerar esta
migración, pareció que había ~40 migraciones locales sin aplicar en remoto
(comparando por timestamp de fichero, justo la trampa que ya documenta este
mismo fichero más abajo). Investigado por separado cruzando por NOMBRE
contra `list_migrations` y verificando cada divergencia con `execute_sql`:
**todas** estaban ya aplicadas en remoto (bajo nombres distintos, por un
squash/renumeración antiguo, o por sesiones en paralelo). Se encontraron y
corrigieron dos ficheros locales obsoletos: `20260731150000_socios_email_...`
tenía un bug (índice sin excluir `borrado_en`) que nunca llegó a aplicarse
porque otra sesión ya había aplicado la versión correcta bajo
`20260730231442` — renombrado y corregido para que coincida.

**RESUELTO (2026-08-06)**: la nota anterior daba por "sin resolver"
`20260730109000_sesiones_reservas_solo_propias_instructor.sql` y
`20260730110000_editar_serie_desde_restringe_instructor.sql` — pero esa nota
quedó desfasada nada más escribirse: esos dos nombres de fichero **no
existen en `main`** (`git show origin/main:supabase/migrations/<fichero>`
falla con "existe en disco, pero no en origin/main"). Solo estaban en la
rama `claude/redesign-team-panel-7c9716`, que en el momento de investigar
esto iba 134 commits por detrás de `main` y no tenía ningún PR abierto —
sus propios PRs ya se habían mergeado todos por separado. Otra sesión ya
había hecho el renombrado correcto DIRECTAMENTE en `main` (mismo patrón que
el caso de `20260731150000_socios_email_...` de arriba): las piezas reales
son `20260730012600_sesiones_reservas_solo_propias_instructor.sql` y
`20260730012700_editar_serie_desde_restringe_instructor.sql`, ya con el
timestamp de aplicación real. No había nada que tocar en `main` — la única
acción real fue corregir esta nota, que describía un problema ya resuelto
en otro sitio.

<!-- verified-notes -->

**2026-12-21 (fundador) — vigente.** Centro de Control, Autopilot, Automatizaciones y las campañas con su
atribución son UNA pantalla: «Rendimiento» (`/rendimiento`, cuatro pestañas en `?tab=`), una sola entrada
del menú y sin submenús. `/centro-de-control` y `/automatizaciones` solo redirigen (`next.config.ts`), y donde
estas notas digan «Centro de Control» hoy es la pestaña Oportunidades, con todo a la vista (sin «Ver todo el
detalle»). El acceso es MIXTO y lo decide cada parte, no la ruta: campañas, para quien ve la página
(propietaria y gerencia, sin plan); automatizaciones, solo la propietaria; oportunidades y Autopilot, solo la
propietaria y con `tieneFeature(…, 'decisiones')`. «Rendimiento» va sin artículo; `/equipo/rendimiento` es
«Rendimiento del equipo». Evidencia: `components/rendimiento/pantalla.tsx`, `lib/permisos-reglas.ts`.
