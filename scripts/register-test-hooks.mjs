import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Hook de resolución solo para `node --test`: sustituye 'server-only' por un
// módulo vacío — nunca toca la resolución de `react` ni de nada más.
//
// Por qué hace falta: `server-only` decide si tira (index.js) o no hace nada
// (empty.js) mirando la condición de exports 'react-server', que Next.js
// activa al compilar un módulo de servidor. `node --test` no pasa por el
// bundler de Next — así que cualquier fichero bajo test que importe (directa
// o transitivamente) un módulo con `import 'server-only'` revienta con "This
// module cannot be imported from a Client Component module", aunque el
// fichero de test no tenga nada que ver con React ni con clientes
// (lib/billing/billing-rules.ts, primer caso real: P-7, 26ª pasada, al
// añadir `server-only` a lib/db/supabase-admin.ts).
//
// La alternativa obvia, `node --conditions=react-server`, se probó primero y
// se descartó: ese flag es GLOBAL y también cambia la resolución de `react`
// (que define su propia condición 'react-server' para React Server
// Components), así que cualquier test que importe algo con
// `react.createContext` (p.ej. lucide-react, vía un componente) revienta con
// "createContext is not a function" — 5 ficheros nuevos en rojo, medido.
// Este hook es quirúrgico: solo intercepta el especificador exacto
// 'server-only'.
//
// No se reutiliza `server-only/empty.js` directamente (Node bloquea esa
// subruta: el `exports` del paquete solo declara ".") — se devuelve un
// módulo síntetico propio, vacío, en su lugar.
const ESPECIFICADOR_VIRTUAL = 'server-only-noop:virtual';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only') {
      return { url: ESPECIFICADOR_VIRTUAL, shortCircuit: true };
    }
    // Alias `@/` de tsconfig, SOLO para `node --test`: permite importar una ruta de app/api y llamarla con una
    // petición real contra el Supabase local. Prueba `.ts`, `.tsx` y `/index.ts`; si no existe, sigue lo normal.
    if (specifier.startsWith('@/')) {
      const base = fileURLToPath(new URL(`../${specifier.slice(2)}`, import.meta.url));
      for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
        if (existsSync(c) && statSync(c).isFile()) return nextResolve(pathToFileURL(c).href, context);
      }
    }
    // `next/server`, `next/headers`… son CJS sin extensión: Node ESM exige `.js`. Solo para `node --test`.
    if (/^next\/[a-z-]+$/.test(specifier)) {
      try { return nextResolve(specifier, context); } catch { return nextResolve(`${specifier}.js`, context); }
    }
    // Relativos sin extensión (`./tipos-clase-tope`): Next/TS los resuelven, Node ESM no. Solo para `node --test`
    // y solo si lo normal falla, para no cambiar nada de lo que ya resolvía.
    if (/^\.\.?\//.test(specifier) && context.parentURL?.startsWith('file:') && !/\.[cm]?[jt]sx?$|\.json$/.test(specifier)) {
      try { return nextResolve(specifier, context); } catch (e) {
        const base = fileURLToPath(new URL(specifier, context.parentURL));
        for (const c of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
          if (existsSync(c) && statSync(c).isFile()) return nextResolve(pathToFileURL(c).href, context);
        }
        throw e;
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === ESPECIFICADOR_VIRTUAL) {
      return { format: 'module', source: '', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
