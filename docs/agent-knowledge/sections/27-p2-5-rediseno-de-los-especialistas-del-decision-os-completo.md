<!-- content-sha256: c111d1a1824c60d5f8fe918ea6bfddda7b5e4af3874d0d2b9e26f848d645515e; original lines: 1057-1150 -->
## P2-5 — rediseño de los especialistas del Decision OS (completo)

Feedback de una cadena de 2 sedes señaló 4 puntos ciegos estructurales en
los especialistas del Centro de Control. El primer borrador de diseño
proponía una reescritura completa de la página ("una tarjeta por
especialista" → "lista única"); revisando la página real
(`app/(dashboard)/centro-de-control/page.tsx`) resultó que **ya era una
lista única priorizada** (Prioridades + Más situaciones, `RecommendationCard`
en grid plano) — las tarjetas por especialista (`SpecialistCard`, "Mi
Equipo") ya vivían en una sección secundaria, no en la vista principal. El
diseño se corrigió sobre la marcha: los puntos ciegos de datos sí eran
reales, pero la reescritura de página no hacía falta — solo faltaba
conectar dos cosas que el backend ya calculaba y la UI nunca mostraba.

**Priorizador de conflictos** (nuevo, pieza central): dos especialistas
pueden tener razón cada uno por su lado y proponer acciones incompatibles
sobre la misma sala/instructora/tipo de clase (p.ej. Ingresos "abre otra
clase" vs Agenda "esta franja va vacía, fusiónala" — literalmente opuestos,
ver comentario de `agenda.ts`: "Cubre el punto ciego de Ingresos, que solo
detecta clases que se LLENAN"). `coordinarColisiones` (`director.ts`) solo
dedupeaba por `socioId` compartido. `Candidata` gana `instructorId`/
`tipoClaseId`/`salaId` opcionales; nuevo `lib/decision/conflictos.ts`
(`detectarConflictos`) con una tabla explícita de pares de
`TipoRecomendacion` opuestos — **no oculta ninguna candidata**, anota
`datosUsados.conflictoCon` en ambas (mismo principio que
`coordinarColisiones`) para que la propietaria decida, no el motor.
`RecommendationCard` ahora pinta ese aviso cuando aparece.

**SnapshotEstudio gana contexto de tamaño**: `sustituciones` (90d) +
`contexto: { nSociasActivas, antiguedadDatosDias, cadenaId, nSedesCadena }`
— base para calibrar umbrales por estudio pequeño/grande/cadena en vez de un
umbral fijo único. `antiguedadDatosDias` sale de `Studio.creadoEn` (alta en
Tentare, no año de apertura del negocio).

Los 4 puntos ciegos, cerrados:
1. **EQUIPO nunca miraba `sustituciones`** — nueva regla E2: una
   sustitución en `contactando` pasado un margen generoso (3h, muy por
   encima del ciclo de reintento automático por candidata, `VENTANA_MAX`=45min)
   genera aviso apuntando a la instructora original de la clase sin cubrir.
2. **INGRESOS exigía lista de espera ≥2 O 5 semanas llenas** antes de
   generar cualquier señal — un estudio nuevo no puede tener 5 semanas de
   historial. Con `contexto.antiguedadDatosDias < 42`, 3 ocurrencias llenas
   ya basta; el techo de confianza sigue en MEDIA (nunca ALTA) porque
   `patronSostenido` sigue exigiendo 5+ semanas.
3. **FINANZAS usaba un índice de UNA suscripción por socia**
   (`suscripcionActivaPorSocio`, pensado para "valor mensual") — con
   `planes_por_tipo_de_clase` una socia puede tener un plan MENSUAL Y un
   bono sueltos a la vez, y el índice solo veía el primero. F1 pasa a
   iterar todas las suscripciones ACTIVAS del snapshot, no el índice de una
   por socia.
4. **CAPTACION dependía de `socio.leadStage`**, que el importador desde
   otra plataforma nunca rellenaba — arreglado en el importador (raíz del
   problema: `lead_stage: 'ACTIVA'` por defecto en altas migradas con
   historial), no en el especialista.

**`DecisionFlag` por especialista, activado**: existía en el esquema
(`dbGetFeatureFlags`/`dbSetFeatureFlag`) pero **sin un solo caller** —
confirmado con grep antes de tocar nada. `motor.ts` ahora filtra
`ESPECIALISTAS` antes de correr nada (opt-out: `false` apaga, ausente o
`true` deja correr). De paso, `CAPTACION` añadido al enum (hueco de
catálogo — `EspecialistaId` ya la tenía).

⚠️ **Gotcha de Inngest, nuevo en esta fase**: `dbGetFeatureFlags` devuelve
un `Map`. Llamarlo directo dentro de un `step.run` lo habría serializado a
`{}` en el replay — el mismo motivo por el que `memoria`/
`dbListMemoriaRows` ya existían separados (comentario en el propio fichero,
`lib/inngest/decision.ts`, que casi se pasa por alto). Nueva
`dbListFeatureFlagRows` devuelve filas crudas; el `Map` se reconstruye
SIEMPRE fuera del step.

**Fuera de este cambio, deferred explícitamente**:
- **Modo aprendizaje granular por especialista** (mostrar resultados de los
  especialistas que ya tienen suficiente historial en vez de ocultar TODO
  el bloque con `!resumen_diario`): toca la forma de `/api/decisiones` y
  necesita verificación visual real antes de tocar el camino que decide qué
  ve la propietaria en su primera pantalla — no se construyó sin poder
  verlo en un navegador autenticado (sin credenciales de sesión de prueba
  en este entorno).
- **Calibración de umbrales con `contexto.nSedesCadena`**: la base
  (`contexto.cadenaId`/`nSedesCadena`) ya existe en el snapshot, pero no
  hay hoy una cadena real de tamaño suficiente para calibrar contra ella —
  fase futura opcional, no construir umbrales a ciegas.
- Ningún especialista `CADENA` nuevo ni dashboard agregado de cadena dentro
  de Decision OS — `cadena_id` sigue siendo puramente de billing.

**Verificación**: `npx tsc --noEmit` + `node --test` en cada PR (>1170
tests en verde en todo momento); tests de regresión explícitos para dos
bugs encontrados DURANTE la implementación (no antes de abrirla) — el
early-return de EQUIPO E1 ("sin clases futuras = vacaciones") descartaba
también las candidatas de E2 ya detectadas, y el gotcha de Inngest de
arriba. UI (`RecommendationCard`/`especialista-info.ts`) no verificada en
navegador autenticado — mismo tipo de limitación que fases anteriores de
este repo cuando no hay credenciales de prueba en el entorno.

<!-- verified-notes -->
