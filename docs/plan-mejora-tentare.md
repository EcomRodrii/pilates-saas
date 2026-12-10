# Plan de mejora de Tentare

Documento vivo. Se actualiza al final de cada bloque de trabajo. Parte de la
auditoría de la app de la alumna del 9-dic-2026 (el informe vive fuera del repo,
por ser público) y **solo** trabaja sobre sus hallazgos.

Regla: una tarea no está «hecha» porque compile; lleva sus pruebas ejecutadas y
dice qué NO se ha podido comprobar. Lo que toca producción, datos, pagos,
permisos o migraciones se presenta antes y espera aprobación.

## Estado de cada hallazgo

| # | Hallazgo | Prioridad | Estado | Nota |
|---|---|---|---|---|
| 1 | PR #3077 (nombres de usuario, bloquear amigas) | P0 | ✅ Resuelto | Ya estaba fusionado en `main` (`2657d0923`). La auditoría lo daba por abierto. Falta probarlo con sesión real. |
| 2 | Tests unitarios que fallan en local | P0 | ✅ Diagnosticado, sin cambio de código | Bloque 1.1. Desfase de `node_modules`, no fallo del código. |
| 3 | Restos de Cloudflare Stream | P1 | 🟡 Código retirado; columna pendiente de OK | Bloque 1.2. |
| 4 | Dos diseños (antiguo y nuevo) | P1 | 🟡 4 fallos reales arreglados; 11 ficheros de tests migrados | Bloques 2 y 4: el resto de CI sigue probando el diseño antiguo. |
| 5 | «Reportar» a una amiga | P1 | 🟡 Construido, PR #3082 abierto | Migración aplicada. Falta fusionar y probarlo con sesión real. |
| 6 | Capacitor / iOS sin validar | P1 | ⛔ Bloqueado por el fundador | Subir el build 3 desde Xcode con su cuenta de Apple y probar en un iPhone real. No se ha tocado el build. |
| 7 | Dynamic Type y accesibilidad | P2 | 🟡 Diseño nuevo hecho | Bloque 4. Quedan tamaños fijos sueltos en componentes. |
| 8 | Safari / WebKit en pantallas nuevas | P2 | ✅ Cubierto en CI | Bloque 3.1. Falta Safari real en iPhone. |
| 9 | On Demand sin validar con estudios | P2 | ⛔ Necesita un estudio real | 0 estudios lo tienen activo. |
| 10 | Tarjeta regalo: IVA y caducidad | P1 | ⛔ Gestoría | No activar en estudios reales hasta cerrarlo. |
| 11 | Analítica de producto | P2 | 🟡 Mapeada, con primeras cifras | Bloque 3.2. |

## Bloque 1 — 10-dic-2026

Rama: `claude/mejora-estabilidad` (worktree `.claude/worktrees/mejora-tentare`,
desde `origin/main` `2657d0923`). PR #3080.

### 1.1 Tests unitarios «que fallan en local»

- **Hallazgo:** la auditoría decía «4 pruebas fallan en este Mac por una
  librería de errores».
- **Causa real:** el `node_modules` compartido tiene `@sentry/nextjs` 10.76.2 y
  `package-lock.json` fija 10.78.0. Con la instalada, `Sentry.captureMessage` no
  existe al importarla en Node puro, y los 4 tests de
  `lib/billing/aviso-margen-gratis.test.ts` que pasan por esa llamada fallan.
- **Qué NO era:** un fallo de lógica. Lanzar `node --test` a pelo sí da un falso
  rojo por `server-only`; `npm test` ya carga el hook
  (`scripts/register-test-hooks.mjs`).
- **Cambio de código:** ninguno; cambiarlo escondería un desfase de entorno.
- **Resultado:** `npm test` → 13.261 pruebas, 13.257 pasan, 4 fallan (solo esas).
- **No comprobado:** que con 10.78.0 pasen (intenté instalarla aparte, pero
  necesita `next`). CI instala el lockfile.
- **Pendiente (decisión del fundador):** reinstalar dependencias en `dev/o` con
  el lockfile; es la carpeta que comparten todas las sesiones.

### 1.2 Cloudflare Stream

- **Hallazgo:** restos del hosting antiguo de vídeo, sustituido por enlaces de
  YouTube en el On Demand nuevo.
- **Comprobado antes de borrar:** ninguna pantalla ni ruta llamaba a este código
  (`git grep` de cada símbolo).
- **Eliminado:**
  - `app/api/ondemand/upload-url/route.ts` (endpoint de subida)
  - `lib/stream.ts`, `lib/stream-playback.ts` y su test
  - `pedirSubidaVideo` y `subirVideoAStream` en `lib/api-client.ts`
  - Las dos variables de Stream de `.env.example`
- **NO tocado a propósito:** la columna `videos_on_demand.stream_uid` y su mapeo
  (`lib/supabase-data.ts`, `lib/types.ts`, `lib/db-types.ts`). Quitarla es una
  migración sobre datos de producción: se presenta primero. Una purga de estudio
  ya documenta que puede haber assets en Stream sin borrar.
- **Pruebas:** `npm test` (misma cifra, sin fallos nuevos) y `tsc --noEmit`
  (con más memoria): único error `passkit-generator`, mismo desfase de
  `node_modules`.
- **Pendiente:** decidir si se borra `stream_uid`; quitar a mano
  `CLOUDFLARE_STREAM_TOKEN` y `NEXT_PUBLIC_CLOUDFLARE_STREAM_CUSTOMER_CODE` de
  Vercel si existen.

## Bloque 2 — 10-dic-2026: el diseño doble, medido

- **Hallazgo nuevo (real):** producción corre el diseño nuevo
  (`NEXT_PUBLIC_APP_CAPA_GLOBAL=on` en Vercel), pero `ci.yml` no pone esa
  variable. De ~135 specs de la app de la alumna, solo 9 fuerzan el diseño
  nuevo; el resto **prueba el diseño antiguo**. CI en verde no garantiza que la
  app que ve la alumna funcione.
- **Prueba hecha:** se hizo el diseño nuevo el valor por defecto del código
  (`off` / `?nueva=0` como salida) y se lanzaron los 93 `student-*.spec.ts` en
  Chromium. Se paró en el test 405 de 641 (lento en este Mac) con **≈68 fallos
  en 21 ficheros**:
  `student-gamificacion` (20), `student-inicio-recien-llegada` (9),
  `student-cabecera-alineada` (6), `student-contraste` (5),
  `student-inicio-segun-el-momento` (3), `student-horario-reservar-fila` (3),
  `student-hilo-mensajes` (3), `student-bonos-movimientos` (3),
  `student-inicio-baldosas` (2), `student-clase-en-curso` (2),
  `student-bonos-heroe` (2) y uno cada uno: `ilustraciones`,
  `heroe-sobre-la-foto`, `fuentes-precargadas`, `foto-perfil`, `ficha-clase`,
  `descubre`, `comunidad`, `cita-manuscrita`, `cabos`, `andamiaje`.
  Los otros ~230 tests ejecutados pasaron. No se vieron los ~236 restantes.
- **Sin determinar:** cuántos de esos fallos son expectativas del diseño antiguo
  y cuántos son fallos reales del nuevo. Hay que abrir cada spec.
- **Cambio de código:** revertido a propósito. Dejarlo habría puesto CI en rojo.
  Funcionaba así: `capaGlobalDeSerie()` = «encendida salvo `off`», usada en
  `decidirCapaGlobal`, `scriptCapaEstudio`, `useCapaNueva` y los 3 usos del
  panel.
- **Cómo hacerlo bien (siguiente paso):** migrar los 21 ficheros uno a uno al
  diseño nuevo, luego cambiar el valor por defecto, luego borrar la rama antigua
  (12 componentes y `student.css` frente a `student-nuevo.css`).
  Alternativa de una línea para el fundador: añadir
  `NEXT_PUBLIC_APP_CAPA_GLOBAL: on` en el `env` de `ci.yml` (mi token no puede
  editar workflows); mismo efecto de tener que migrar los 21 specs.

## Bloque 3 — 10-dic-2026

### 3.1 WebKit

- `student-amigas`, `app-alumna-on-demand` y `student-perfil-tarjeta` no corrían
  en WebKit. Añadidos al proyecto `webkit-publico` de `playwright.config.ts`.
- **Prueba:** 12 de 12 pasan en WebKit en local.
- **No comprobado:** lo que cuesta en CI (medirlo en los artefactos `timings-*`
  del PR) ni Safari de iOS real.

### 3.2 Analítica de la app de la alumna

- PostHog **excluye a propósito** `/portal` y `/app` (privacidad y declaración
  «App Privacy» de Apple, `lib/posthog-privacidad.ts`). No se añade seguimiento.
- En servidor hay eventos por estudio, sin datos personales
  (`lib/analytics-eventos.ts`: reservas, pagos, suscripción, activación).
- Activación y retención de alumnas **se pueden calcular desde la base de datos**
  sin seguir a nadie: comprobado con una consulta de solo lectura. Las cifras no
  se versionan (repo público).
- **Límites:** incluyen reservas hechas desde el mostrador (no solo desde la app)
  y estudios de prueba.
- **Siguiente:** si interesa, enseñarlo en `/interno` con una consulta de solo
  lectura (sin migración).

## Bloque 4 — 10-dic-2026

### 4.1 Reportar a una amiga (PR #3082)

- Aprobado y construido sobre la moderación que ya había (`denuncias`).
  Reportar también bloquea. Lo revisa el estudio, que puede quitarle Amigas.
- Quitarle Amigas usa una columna nueva, `socios.amigas_suspendidas_en`
  (migración `20261210012106`, aplicada). No se borra nada.
- **Pendiente:** no hay botón para devolverle Amigas a quien se le quitó.
- **No comprobado:** el recorrido con una sesión real.

### 4.2 Los 21 specs contra el diseño nuevo (pasada completa)

175 tests en Chromium: 121 pasan, 54 fallan. Una primera causa común era del
andamiaje (faltaba simular `/api/app/seguir`).

- **Fallos reales, arreglados:**
  - Inicio anunciaba como «Próximamente para ti» una clase que se estaba dando.
    Ahora dice «Tu clase, en curso» y hasta qué hora. Test nuevo con `?nueva=1`.
  - «Cerrar sesión» no llegaba a contraste AA (4,25). Usa el rojo de texto.
- **El resto, revisado por su mensaje de error:** apuntan a cambios de diseño
  (pestañas en fidelidad, sin barra inferior, otros títulos y accesos). Solo se
  ha abierto el código de unos pocos: pueden esconder algún fallo más.
- **Pruebas:** `student-clase-en-curso` 12/12; `student-contraste` con el diseño
  nuevo 14/14; `npm test` solo los 4 fallos conocidos.

- **Migrado:** `student-gamificacion` al diseño nuevo (29/29). Lo enciende el
  propio test, así que CI lo prueba sin tocar el workflow. Los demás ficheros
  siguen pendientes.

- **Segunda tanda:** diez ficheros más migrados con `e2e/diseno-nuevo.ts`. Al
  hacerlo salieron dos fallos reales más, arreglados:
  - Si Amigas no cargaba, «Mi perfil» quedaba entero en error y sin acceso a
    cambiar la foto.
  - En las secciones, el título estaba oculto también para VoiceOver.
- **Sin migrar a propósito:** Inicio y horario (otra sesión los está cambiando)
  y los de ilustraciones y cita manuscrita, que prueban piezas del diseño
  antiguo y se irán con él.
- **Observado, sin cambiar:** Clases no tiene encabezado en el diseño nuevo.

### 4.3 Letra grande del iPhone

- Los 9 tamaños fijos de `student-nuevo.css` siguen ahora `--escala-texto`
  (en la web vale 1: no cambia nada). La inicial del logo no crece: va en un
  círculo de tamaño fijo.
- **Comprobado:** captura de Inicio forzando la escala a 1,35, sin cortes.
- **No comprobado:** las demás pantallas ni un iPhone real.
- **Quedan:** unos 28 tamaños numéricos en línea en componentes y 7 en
  `student.css` (varios son cifras grandes o campos de formulario).

## Siguientes bloques (por orden)

1. **Diseño doble:** migrar los ficheros que quedan, cambiar el valor por
   defecto y retirar la rama antigua. Se mantiene `?nueva=0` hasta el final.
   Los de Inicio y horario, después de los cambios que otra sesión está
   haciendo ahí.
2. **Letra grande:** los tamaños en línea que quedan.

## Bloqueos que dependen del fundador

- Subir el build 3 a TestFlight desde Xcode y probar en un iPhone real.
- Gestoría: IVA y caducidad de la tarjeta regalo.
- Elegir un estudio para activar On Demand.
- Reinstalar `node_modules` de `dev/o` con el lockfile.
