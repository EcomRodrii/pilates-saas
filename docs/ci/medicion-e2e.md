# Medición de reparto E2E

Sin servicios ni dependencias nuevos. Los scripts solo leen GitHub y descargan
artefactos existentes; no disparan workflows. Los informes se guardan fuera del
repositorio público. Requieren Node, Python 3 y gh ya disponibles.

## Perfil

Descargar los 12 `timings-*` de UN run completo y correcto en una carpeta vacía:

```sh
python3 scripts/ci/descargar-timings.py RUN /tmp/tentare-timings-RUN
node scripts/perfil-duraciones-e2e.js /tmp/tentare-timings-RUN
node scripts/shard-e2e-by-duration.js --check --de=12
python3 -m unittest discover -s scripts/ci -p 'test_*.py'
```

La atribución usa el primer spec raíz del árbol, nunca el helper que declara el
test. Suma todos los proyectos e intentos. Rechaza JSON ilegible, duraciones
inválidas, duplicados entre shards y totales incoherentes. Excluye entradas
obsoletas del perfil y las enumera. Los specs nuevos o sin duración positiva
usan la mediana positiva del perfil (30 s si no existe ninguna); no son mediciones.
Los tiempos sumados de tests no equivalen a tiempo de reloj con workers paralelos.

## Diez ejecuciones normales

Después de incorporar el cambio, registrar en orden las diez siguientes CI
normales que lo contengan, incluyendo canceladas y fallidas; no repetir ni lanzar
runs. Guardar IDs, SHA y evento. Usar una carpeta de descarga nueva por informe:

```sh
python3 scripts/ci/informe-e2e.py ID1 ID2 --artifacts /tmp/tentare-informe-nuevo > /tmp/tentare-informe.json
```

El informe incluye tiempos reales de cada shard, exceso del máximo sobre la
mediana, duración total, minutos acumulados de jobs, fallos de intentos,
reintentos de Playwright (número de resultados con retry > 0, no suma de índices), sumas por proyecto y tiempos de pasos de caché (incluidos post).
El intervalo created_to_started es started_at menos created_at del job cuando GitHub aporta ambos; puede incluir espera de dependencias y no se presenta como cola pura.
no se estiman con el inicio del workflow porque eso mezclaría dependencias y cola.
Los minutos de jobs no representan facturación. Se rechazan runs con run_attempt distinto de 1 para evitar mezclar artefactos de distintos intentos; se conservan como no comparables dentro de las diez ejecuciones.

PR y push se agrupan por separado. Ejecutar el mismo informe para una muestra
anterior comparable y comparar las medianas de cada evento. Objetivo: reducir
al menos 20 % el exceso del shard más lento sobre la mediana, sin pérdida de
cobertura ni aumento de reintentos. Cambios de suite, configuración o concurrencia
se señalan; no atribuir su efecto al perfil. Con menos de 12 artefactos el informe
marca muestra incompleta. Si faltan artefactos, el run se canceló, fue reejecutado o no ha terminado, el informe registra comparable=false y el motivo, y continúa. No sustituir silenciosamente el run.

La medición no está programada como automatización: se ejecutará contra esos IDs
cuando existan. No se modifica ningún workflow, check requerido ni política de deploy.

## Cachés

En el run 52054890827, restaurar node_modules: 18 pasos, 192 s acumulados,
máximo 14 s. Post node_modules: 5 s; setup-node: 128 s; post setup-node: 4 s.
TypeScript restore/post: 1/1 s; ESLint: 1/1 s; Next: 2/1 s; Turbo: 0/0 s.
Los pasos post no prueban una creación de caché: pueden ser aciertos sin escritura.
Sin evidencia comparativa de instalaciones en frío y aciertos no se propone
cambiar claves, aislamiento ni política de caché en este lote.

Los totales sourceProjectsMs/sourceTotalTime describen la fuente completa; totalTime describe solo los specs vigentes después de excluir obsoletos. No confundirlos al reconciliar. El modo --check rechaza perfiles obsoletos: si main elimina specs, hay que refrescar el perfil antes de incorporarlo.

La descarga verificada consulta run y artefactos en GitHub: exige mismo run/SHA, nombres timings-1 a timings-12 y un único intento. Comprueba SHA-256 del ZIP contra digest de GitHub, extrae solo el JSON esperado y guarda su hash en provenance.json. El generador exige ese manifiesto y vuelve a comprobar cada JSON. El manifiesto local no es una firma: no protege contra manipulación deliberada conjunta del manifiesto y los archivos; la cadena de confianza parte de la descarga autenticada de GitHub. Si GitHub no aporta digest, falla sin generar perfil.

Recuentos por proyecto: tests cuenta cada test/proyecto una vez; attempts cuenta resultados, incluidos reintentos; outcome_* conserva el estado final de Playwright y attempt_* los estados de cada intento. Los recuentos se refieren a los 12 shards, no al job separado de capa por defecto. Los no comparables permanecen en el denominador de ejecuciones y conclusiones, pero no entran en medianas de rendimiento.
