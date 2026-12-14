<!-- content-sha256: 1d937260eeeff56f93f5fd083a8e05d55dd3bf87075707fe303988499944943f; original lines: 14-50 -->
- **Tests**: unitarios con `node --test --experimental-strip-types` sobre `lib/**/*.test.ts`
  (no Jest/Vitest). E2E con Playwright en `e2e/*.spec.ts`, mockeando red con `page.route`.
  Los imports relativos dentro de `lib/` necesitan la extensión `.ts` explícita
  (`tsconfig.json` tiene `allowImportingTsExtensions` justo para esto) — sin ella, pasa en
  local pero rompe en CI.
  Los **dos puntos ciegos históricos** de la suite —que costaron #500/#505/#560 y #565—
  están cubiertos desde 2026-08-13, pero cubiertos NO es «resueltos para siempre»:
  - **(1) Ningún test veía un 4xx**, porque `page.route` siempre devolvía 200: una pantalla
    que escribe podía anunciar éxito con el servidor diciendo que no. Ya hay mocks de
    400/500/red caída (`e2e/reservar-el-servidor-dice-no.spec.ts`, #992).
    ⚠️ **Un test de camino de fallo SIN contador de peticiones es hueco.** En `/reservar`,
    `handleReservarCalendario` deriva al modal de acceso y no escribe salvo que se cumplan
    tres cosas a la vez (sesión de portal + `socio.aceptacionContrato` + gate en falso), así
    que «no mintió» puede ser verdad por no haber intentado nada — pasó, con dos tests en
    verde. Siempre `expect(intentos).toBeGreaterThan(0)`, y reutiliza el andamiaje
    `e2e/socia-lista.ts` en vez de rehacerlo.
  - **(2) Los e2e solo corrían en Chromium.** Ahora el proyecto `webkit-publico`
    (`playwright.config.ts`, #998) pasa por WebKit/iPhone las pantallas PÚBLICAS —
    `/reservar`, el widget que el estudio incrusta en su web, y desde **#1869 también la
    app de la alumna** (`app/portal/[slug]`, ocho specs), que se usa desde el móvil de la
    socia. El panel queda fuera a propósito: se usa desde el iPad de recepción, pero ahí
    hay alguien que puede avisar; una socia con la app rota se va y no lo cuenta. Añadir
    una spec exige ese criterio (pública + la sufre alguien de fuera) Y medir lo que
    cuesta: las ocho de la alumna son **140 s de trabajo, +3 %** del e2e (1,58× lo que
    cuestan en Chromium), y ese número sale de **sumar las duraciones por test** de los
    artefactos `timings-*` — el wall clock del run entero se mueve más que el propio
    cambio (2.806 s vs 2.833 s: ruido). Con `--reporter=blob,json` el log no nombra ni un
    test, así que «ha corrido» se demuestra contando por `projectName` en esos artefactos.
    ⚠️ La clave de caché de navegadores lleva **qué** navegadores contiene
    (`-chromium-webkit`): sin eso, añadir uno acierta con la caché vieja, el install se
    salta por su `if` y los tests mueren con «Executable doesn't exist» — se lee como fallo
    de test y no lo es.
  ⚠️ **Nada de esto sustituye mirar.** WebKit de Playwright NO es Safari de iOS (comparten
  motor; permisos de portapapeles y gestos, no), y un mock nunca es el servidor real. Lo que
  dependa de una respuesta real o de un navegador concreto **sigue habiendo que mirarlo**:
  el bug de #994 —tres pantallas diciendo «Copiado» con el portapapeles vacío— salió de
  leer el código buscando APIs que Safari no resuelve, no de un test.
<!-- verified-notes -->
