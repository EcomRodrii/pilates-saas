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
| 4 | Dos diseños (antiguo y nuevo) | P1 | ⏳ Medido, sin tocar | Acotado: 12 ficheros usan `useCapaNueva` + `student-nuevo.css` (142 líneas). Siguiente bloque. |
| 5 | «Reportar» a una amiga | P1 | ⏳ Necesita aprobación | Escribe datos nuevos (tabla y permisos): se presenta primero. |
| 6 | Capacitor / iOS sin validar | P1 | ⛔ Bloqueado por el fundador | Subir el build 3 desde Xcode con su cuenta de Apple y probar en un iPhone real. No se ha tocado el build. |
| 7 | Dynamic Type y accesibilidad | P2 | ⏳ | Solo escala lo medido en `--t-*`; lo que lleva `px` fijo no. Falta inventariar. |
| 8 | Safari / WebKit en pantallas nuevas | P2 | ⏳ | El proyecto `webkit-publico` ya cubre la app de la alumna; falta ver si incluye Amigas, Perfil y On Demand. |
| 9 | On Demand sin validar con estudios | P2 | ⛔ Necesita un estudio real | 0 estudios lo tienen activo. |
| 10 | Tarjeta regalo: IVA y caducidad | P1 | ⛔ Gestoría | No activar en estudios reales hasta cerrarlo. |
| 11 | Analítica de producto | P2 | ⏳ | Ya hay `posthog-js` y `components/analitica/hitos-activacion.tsx`; falta mapear qué eventos existen en la app de la alumna antes de añadir ninguno. |

## Bloque 1 — 10-dic-2026

Rama: `claude/mejora-estabilidad` (worktree `.claude/worktrees/mejora-tentare`,
desde `origin/main` `2657d0923`). **Sin commit todavía.**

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

## Siguientes bloques (por orden)

1. **Diseño doble:** retirar la rama antigua de los 12 ficheros con
   `useCapaNueva`, con los e2e de esas pantallas. Antes, decidir si se mantiene
   el interruptor por dispositivo (`?nueva=0`).
2. **Reportar a una amiga:** diseño (tabla, permisos, a quién llega) para
   aprobación antes de escribir nada.
3. **Cobertura WebKit** de Amigas, Perfil y On Demand.
4. **Mapa de analítica** de la app de la alumna (qué eventos hay y cuáles faltan
   para activación y retención).
5. **Dynamic Type:** inventario de tamaños fijos en `student.css`.

## Bloqueos que dependen del fundador

- Subir el build 3 a TestFlight desde Xcode y probar en un iPhone real.
- Gestoría: IVA y caducidad de la tarjeta regalo.
- Elegir un estudio para activar On Demand.
- Reinstalar `node_modules` de `dev/o` con el lockfile.
