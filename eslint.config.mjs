import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import globals from "globals";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Un `// comentario` suelto entre etiquetas JSX no es un comentario: React lo
  // pinta como TEXTO. Pasó el 29-sep-2026 en la raíz de /reservar (se veía
  // «// `reservar-raiz` (app/globals.css) recorta…» encima de la página) y solo
  // lo cazó una captura. Cero casos en el repo al activarla.
  { rules: { "react/jsx-no-comment-textnodes": "error" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Paquete COMPILADO y minificado del panel de demostración (scripts/build-demo-panel.mjs), versionado a propósito:
    // su fuente es lib/demo/panel/, que sí se lintea, y bundle.test.ts garantiza que es lo que sale de ella.
    "public/demo-panel.js",
    // Feature-freeze (lib/frozen-features.ts, docs/FEATURE-FREEZE-2026-07.md):
    // los `*.frozen.tsx` están APARCADOS a propósito y no entran en ningún
    // build — `app/kiosk/` ni siquiera tiene stub, da 404 natural. Lintarlos
    // solo produce ruido sobre código que nadie ejecuta, y "arreglarlo"
    // significaría editar ficheros congelados, que es justo lo que la
    // congelación pide no hacer. Si algún día se reactivan (renombrando a
    // page.tsx), vuelven a entrar en el lint solos.
    "**/*.frozen.tsx",
    "**/*.frozen.ts",
    // Generado por scripts/build-widget-bundle.mjs (esbuild, minificado) —
    // no es código fuente, es exactamente lo mismo que `.next/**` de arriba
    // pero para el bundle embebible.
    //
    // ⚠️ 62ª pasada: el script genera TRES bundles (líneas 80, 94 y 106 de
    // scripts/build-widget-bundle.mjs) y aquí solo estaba ignorado el primero.
    // Medido: tras `npm run build:widget`, `npm run lint` pasaba de 0 a 772
    // avisos, todos de `widget-popup.js` y `widget-checkout.js`. En local solo
    // es ruido, pero CI lintea con `--max-warnings 0` (.github/workflows/ci.yml),
    // así que cualquier flujo que linte después de generar los bundles falla
    // por código que nadie escribió.
    "public/widget.js",
    "public/widget-checkout.js",
    "public/widget-popup.js",
    // El proyecto nativo de iOS (docs/APP-IOS.md): `cap sync` copia ahí la
    // página de «Sin conexión» y los `cordova*.js` vacíos de Capacitor. Es
    // salida generada, igual que `.next/**`.
    "ios/**",
    // Supabase local runtime output (including generated edge-runtime bundles).
    "supabase/.temp/**",
  ]),
  {
    // Los scripts de `scripts/*.mjs` son el ÚNICO código del repo que nadie
    // type-chequea (no son TypeScript) y que ningún test ejecuta: solo corren
    // cuando alguien los lanza a mano o desde CI. Sin `no-undef`, una variable
    // que no existe pasa el lint y `node --check` —que solo mira sintaxis— y
    // revienta en ejecución.
    //
    // Pasó de verdad: `PROTOTIPO` se coló sin definir en
    // otro script de comparación al copiar una línea, con
    // lint y `node --check` en verde, y solo se vio al ejecutarlo.
    //
    // `no-undef` viene apagado de eslint-config-next porque para TypeScript lo
    // cubre el compilador; aquí no hay compilador que lo cubra.
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { "no-undef": "error" },
  },
  {
    // `no-unused-vars` sin opciones marca como deuda dos idiomas que este repo
    // usa a propósito para decir "esto sobra AQUÍ", que es justo lo contrario:
    //
    //   const { id: _i, studioId: _s, ...esperado } = guardado;  // omitir claves
    //   catch { }                                                // el error da igual
    //
    // `ignoreRestSiblings` es además el valor por defecto de la regla base de
    // eslint; aquí se había perdido al no pasar opciones. Declararlo no es
    // relajar nada: lo que sí lo sería es dejar 200 avisos y que nadie los mire.
    // El prefijo `_` queda como la única forma de callar la regla, y se ve.
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", {
        ignoreRestSiblings: true,
        varsIgnorePattern: "^_",
        argsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
      }],
    },
  },
  {
    // `any` en pruebas: los dobles de test son parciales a propósito. Un mock
    // de PostgREST o de `page.route` tipado al milímetro no aporta seguridad
    // —el objeto real nunca pasa por ahí— y sí obliga a inventar interfaces
    // que solo existen para el test. 49 de los 53 `any` del repo vivían aquí.
    //
    // ⚠️ Esto NO afecta a código de producción: allí `no-explicit-any` sigue
    // siendo error, y los 4 que había se han tipado de verdad.
    files: ["e2e/**/*.ts", "e2e/**/*.tsx", "**/*.test.ts", "**/*.test.tsx"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // La app de la alumna se sirve SIN `AuthProvider` ni `StudioProvider`
    // (components/raiz/proveedores-raiz.tsx): así no descarga ~65 KB gz de código
    // del panel en cada arranque. Un `useStudio()` o un `useRol()` aquí no
    // fallaría en el lint ni en `tsc`: lanzaría en ejecución, en el móvil de la
    // socia. Esta regla lo para al escribirlo; el import INDIRECTO lo caza
    // `e2e/student-sin-codigo-del-panel.spec.ts`, que mira el JS descargado.
    files: ["app/portal/**/*.{ts,tsx}", "components/student/**/*.{ts,tsx}", "lib/student/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [
          ...["@/lib/studio-context", "@/lib/auth-context", "@/lib/core-context", "@/lib/permisos"].map((name) => ({
            name,
            message: "La app de la alumna no monta los providers del panel: ver components/raiz/proveedores-raiz.tsx.",
          })),
          {
            name: "@/lib/api-client",
            message: "Es el cliente del panel (~3.800 líneas): lo de la alumna está en @/lib/student/api-publica.",
          },
        ],
      }],
    },
  },
  // Aquí vivía el bloque que bajaba a "warn" 5 reglas de react-hooks
  // (`set-state-in-effect`, `purity`, `refs`, `preserve-manual-memoization`,
  // `immutability`) mientras se saldaba la deuda con la que llegaron. Su propio
  // comentario decía "al llegar a 0, borrar este bloque entero — no relajarlo
  // más", y eso es lo que se ha hecho: vuelven a su severidad por defecto, que
  // es error. Con el contador a 0 y el `--max-warnings 0` del workflow, ni un
  // aviso nuevo puede volver a acumularse sin que alguien lo vea.
]);

export default eslintConfig;
