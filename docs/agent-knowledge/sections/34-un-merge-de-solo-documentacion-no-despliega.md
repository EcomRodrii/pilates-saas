<!-- content-sha256: 9b9d25c4fb6e5c66030f90fac60c3f47b10e3f2c28a053256b82c0e782b83385; original lines: 1500-1520 -->
## ⚠️ Un merge de solo documentación NO despliega

`vercel.json` lleva un `ignoreCommand` que **cancela el build** cuando el diff
contra el commit anterior solo toca `docs/**`, `**/*.md`, `e2e/**`,
`**/*.test.ts`, `supabase/**`, `.github/**` o `.claude/**` (los tres últimos desde
6-oct-2026: el build de Vercel es el 94 % de la factura, $62 de $67 al mes, y una
migración o un workflow no cambian lo que se construye; el `db-types.ts` que
acompaña a una migración sí dispara el build). Es deliberado (ahorra builds), pero tiene una trampa: el check
de Vercel sale **verde** igualmente, con el texto «Canceled by Ignored Build
Step». Verde ahí significa «no había nada que construir», no «desplegado».

Costó una hora de diagnóstico equivocado: tras añadir `TURNSTILE_SECRET_KEY` en
Vercel se mergeó un PR de solo `.md` para forzar el despliegue, el check salió
verde, la variable seguía sin aplicarse y se dio por hecho que estaba mal
puesta. No lo estaba — **no había habido ningún build**.

Regla: para que producción recoja una variable de entorno nueva hace falta un
cambio que toque **código**. Y al comprobar un despliegue, mirar que el build
corrió de verdad, no solo que el check está en verde — es el mismo error de
categoría que ya documenta [[deploy-atascado-rate-limit-vercel]].

<!-- verified-notes -->
