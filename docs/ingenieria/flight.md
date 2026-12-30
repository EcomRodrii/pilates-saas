# Flight: módulo independiente, pendiente de integración

Estado: sin imports desde endpoints, sin cambios de permisos/negocio, sin envío,
sin claves nuevas configuradas ni colector. Usa Node crypto/performance y un
adaptador inyectable a startInactiveSpan de Sentry existente; no inicia SDK/OTel.
El proyecto declara Sentry11.20 y auto-instrumentations-node0.80. El node_modules
compartido local contiene Sentry10.76.2: no se instaló ni copió nada. El contrato
se comprueba localmente contra los tipos disponibles, no garantiza el SDK11 en CI.

## Entrada y cierre

crearFlight requiere una clave interna de al menos32 caracteres, diferente por
entorno. No reutilizar claves Supabase/Stripe ni exponer esta clave al cliente.
Muestreo por defecto0; no cambia variables ni transport de Sentry. Su posible
integración requiere revisión explícita y una fuente segura de clave ya existente.

iniciar recibe estudioId DEL contexto autorizado y el ID de operación existente;
no se aceptan scopes del body sin autorización. Si no hay ID, genera UUID.
Los ID emitidos son HMAC(clave, estudio+tipo+ID), no los IDs originales. La misma
operación en otro estudio produce otra identidad. Es correlación, NO autenticación,
RLS ni idempotencia de negocio. No usar estos IDs para autorizar ni omitir acciones.

Ejecutar acciones con flight.ejecutar: termina success al resolver y exception al
rechazar, propagando el MISMO error. Para rechazo de negocio que resuelve con un
resultado, llamar cerrar('failure','REJECTED') DENTRO de la acción antes de retornar.
Los códigos cerrados son REJECTED, DEPENDENCY, UNEXPECTED; éxito usa NONE. No se
inspecciona error.message ni payload. Hitos: accepted/authorized/loaded/completed.

Un intento recuperable debe ocurrir dentro de la acción: Flight no reintenta nada.
Reusar la identidad en este proceso conserva el primer terminal y evita doble span;
la acción se ejecuta igualmente. TTL5min,1024 identidades máximas. La expiración se purga al siguiente iniciar,
no mediante un temporizador; la retención en un proceso inactivo puede durar más. No hay deduplicación
distribuida ni garantía exactly-once tras reinicio/TTL. No extenderla con Redis ni BD.
Cualquier idempotencia existente continúa siendo responsabilidad del negocio.

## Límites y Sentry

Muestreo determinista con tasa configurada máxima1% (no garantiza una proporción
exacta en muestras pequeñas); límite duro de diez aperturas por ventana móvil de
60s/POR INSTANCIA de crearFlight. Para que sea por proceso, reutilizar una sola
instancia. Crear una por request multiplicaría el presupuesto y perdería deduplicación. Cuatro nombres de hito,
dos tipos de operación (room58.read/manager.read), tres códigos de error; duración
acotada a una hora e intentos a1000. IDs HMAC solo atributos de span, nunca nombres,
metric labels ni tags globales. La cardinalidad de atributos de correlación no es
cero: se acota volumen por proceso; no se promete un límite global de cuenta.

El adaptador se abre al comenzar dentro del contexto de request: onlyIfParent=true
conserva correlación de Sentry/OTel sin forzar nuevas transacciones. Si no hay padre
muestreado puede ser no recording. estado().entrega='recorded' significa aceptado
por el adaptador, NO confirmación de envío ni almacenamiento. Fallos de instrumentación
se indican como failed; no suprimen ni reemplazan errores de negocio. No captureException,
logs, PII, tokens, emails, tarjetas ni datos de salud en el registro. Quien integre debe
seguir pasando por el saneado existente y revisar sus reglas sobre nuevos atributos.

Usar ejecutar como entrada evita olvidar el cierre. Si se usa iniciar/cerrar a mano,
el llamador debe cerrar en todos los caminos; no retener una operación abierta.

## Primera integración propuesta (sin aplicar)

ROOM58/Manager: elegir con el responsable un manejador de lectura no modificado por
Claude; iniciar DESPUÉS de autorizar, reutilizar su ID interno y conservar contexto
de request. Medir accepted/authorized/loaded con resultados sintéticos primero.
No se instrumenta todavía /api/estado-estudio ni reembolsos, reservas o cobros.
El ID operacionId de /api/payments/refunds es un ejemplo de correlación existente,
no autorización para intervenir ahí. No añadir trazas globales a instrumentation.ts.

Verificación ligera:

```sh
node --experimental-strip-types --test lib/flight/operacion.test.ts
```

Cubre éxito, rechazo, excepción original, reintento sin doble evento, aislamiento
de IDs por estudio, privacidad, fallo del destino, sampler, presupuesto y cierre
del adaptador. No equivale a validación de RLS ni integración Next/Sentry desplegada.

Referencia: https://opentelemetry.io/docs/what-is-opentelemetry/

## Revisión previa a integrar

Los identificadores emitidos son seudónimos correlacionables, no datos anónimos.
No se aceptan campos arbitrarios, mensajes de error ni datos de negocio en el
registro. La clave y la referencia al destino se fijan al crear la instancia.
IDs de entrada no textuales se rechazan antes de serializar o abrir el destino.
No configurar clave ni envío como parte de esta entrega.

La deduplicación conserva el primer terminal durante la ventana local: una acción
repetida después puede fallar y su error se propaga, pero no reescribe el evento
anterior. No reutilizar un mismo operacionId para lecturas independientes. No hay
resumen agregado de reintentos distribuidos ni protección de concurrencia de
negocio. Esa es una limitación de esta primera entrega, no una garantía exactly-once.
Antes de instrumentar Manager, acordar qué identifica una operación lógica y cómo
se reutiliza su identidad entre intentos.

Los fallos síncronos del destino quedan en entrega=failed y no alteran el resultado
de negocio. No se observa entrega asíncrona del transport Sentry; recorded no prueba
recepción remota. Solo integrar con el SDK real del entorno validado y mantener la
captura de errores existente. El falso SDK en los tests demuestra contrato y cierre,
no la propagación real de contexto en Next/Sentry11.

## Identidad de lectura Manager e integración propuesta

Unidad lógica: una ejecución de GET /api/estado-estudio que YA pasó
verificarSesionStaff. Comienza después de la autorización y termina al resolver
los conteos (o propagar su excepción). No representa toda la sesión del usuario,
una navegación ni el resultado cacheado. La duración excluye autenticación y
serialización final de la respuesta en esta propuesta.

Cada GET recibe UUID nuevo generado en servidor; Flight deriva HMAC con estudio
real autorizado + manager.read + ese UUID. Otra recarga, polling o repetición
HTTP es otra lectura y otro terminal. No usar headers request-id, studioId del
body, sessionId o un id del navegador para deduplicarla. Un ID de negocio ya
existente solo sirve cuando designa ESA misma operación lógica, no este GET.
Los reintentos internos ya existentes en contarConteosEstudio permanecen dentro
del callback y comparten Flight. intentos cuenta entradas a ejecutar, NO infiere
el número de consultas o reintentos internos de dependencias.

lib/flight/lectura-manager.ts implementa esta entrada independiente. La propuesta
para el endpoint llama ejecutarLecturaManager(undefined, sesion.studioId, leer)
DESPUÉS del 401. undefined mantiene apagado todo Flight: no fábrica, clave, HMAC,
SDK ni exportador en esa ruta. Conserva el objeto devuelto por leer y la misma
excepción. El patch apagado está aplicado LOCALMENTE al endpoint, pendiente de revisión; no publicado. Cuando se apruebe una activación
se necesitará una única instancia por proceso y una clave apropiada; esta entrega
no configura ninguna. accepted/authorized se anotan ambos después de autenticar:
no deben interpretarse como una medición del coste de autenticación.

## Contraste Sentry 11, sin instalar dependencias

El lockfile de main3552f1dd resuelve @sentry/nextjs, core, node y opentelemetry a
11.27.0, aunque package.json declara ^11.20.0. Se inspeccionó el tag11.27.0,
commit3498d8e505b9b8c78436c176f9085c06a6de9d2c, sin instalar ni ejecutar el SDK.

Cadena de API: nextjs/server exporta su wrapper nextSpan.startInactiveSpan;
fuera de build delega coreStartInactiveSpan(options). En build devuelve un span
no recording. Los tipos StartSpanOptions admiten onlyIfParent. Las pruebas
oficiales de opentelemetry cubren que el span inactivo es hijo del contexto actual,
no cambia el padre activo y no registra span cuando falta padre con onlyIfParent.

La correlación propuesta es con la MISMA traza de request, como hijo de su span
activo. Flight no se vuelve span activo: las consultas posteriores no se convierten
automáticamente en hijas de Flight; pueden ser hermanas en esa misma traza. Tampoco
se añade flight.id al evento global de error ni se cambia user/scope. No prometer
una jerarquía que la API inactiva no establece.

Validado aquí: contrato de API frente a fuente fijada11.27, tipos locales del SDK10
instalado, entry point sintético del helper y aislamiento de dos contextos async
concurrentes. No validado: ejecución del SDK11 real, propagación Next/OTel desplegada,
muestreo efectivo y recepción en Sentry. Las pruebas oficiales se LEYERON, no se
hicieron pasar como ejecutadas localmente. Antes de activar, hará falta una prueba
con el SDK11 ya presente en su entorno autorizado y transport ficticio, sin envío.

Referencias fijadas:
- https://github.com/getsentry/sentry-javascript/blob/3498d8e505b9b8c78436c176f9085c06a6de9d2c/packages/nextjs/src/common/utils/nextSpan.ts
- https://github.com/getsentry/sentry-javascript/blob/3498d8e505b9b8c78436c176f9085c06a6de9d2c/packages/opentelemetry/test/trace.test.ts
- https://github.com/getsentry/sentry-javascript/blob/3498d8e505b9b8c78436c176f9085c06a6de9d2c/packages/core/src/types/startSpanOptions.ts

## Comprobación local de la ruta apagada

GET /api/estado-estudio se ejecutó directamente con NextRequest/NextResponse,
construirEstadoEstudio y ejecutarLecturaManager reales. Solo la frontera de sesión,
cliente admin y consultas usa dobles sintéticos. Ocho casos: 401 sin BD; DTO/status
JSON de éxito; rol INSTRUCTOR sin fuentes; excepción idéntica en sesión, admin,
lectura y DTO; dos peticiones concurrentes con sesiones distintas. Se bloquean
fetch y carga de Sentry/fábrica Flight durante estas pruebas. La respuesta mantiene
los conteos null y las fuentes omitidas; no se convierten fallos en ceros ni en 200.

La suite usa los hooks existentes de scripts/register-test-hooks.mjs. En esta copia
sin node_modules se añadió SOLO un preload temporal fuera del repo para resolver
los paquetes ya instalados de la copia original, sin instalar/copiar dependencias.
Eso no valida JWT, MFA, reglas de autorización internas, RLS o acceso real a BD:
no se modificaron esos módulos y esta prueba verifica el contrato del GET con su
frontera de autorización. Tampoco ejecuta el servidor Next desplegado ni Sentry11.
Sentry11 real sigue pendiente de estar disponible, sin activar ningún envío.
