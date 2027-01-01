# Inngest sin datos personales: cola interna (prototipo, apagado)

Primer flujo: pedir valoración tras la clase (no mueve dinero). El resto de funciones
de Inngest **no cambia** y sigue como estaba.

## Protegido y retenido (manda sobre lo demás de este documento)

- `COLA_PROTEGIDOS=<id>@AAAA-MM-DD`: desde ese día el trabajo del estudio va **siempre** por la cola, aunque el
  modo sea `drenar` o no esté definido. **Para un estudio protegido no vale ninguna vuelta atrás de abajo**: `drenar`
  no lo devuelve a Inngest.
- `COLA_RETENIDOS=<id>`: protegido y además sin ejecutar. Las tareas se guardan y se devuelven cada 15 min sin
  gastar intento. Es la forma de parar: quitar la variable las libera. `CAMPANAS_PAUSADAS_ESTUDIOS` retiene igual
  las campañas ya encoladas.
- Lo que seguía en Inngest se aparta al despertar: campañas, sustituciones y sugerencias (analizar, ejecutar) pasan
  a la cola con su clave; el resto termina sin hacer nada y lo recoge el barrido siguiente. Un paso que ya estaba
  en marcha al desplegar termina donde estaba.
- Al liberar: impagos y automatizaciones de días pasados caducan; valoraciones de más de 24 h, también. Las
  campañas y las sugerencias aprobadas **sí se ejecutan**: revisarlas antes de quitar la variable.
- Con todos los modos apagados, lo guardado solo lo ejecuta `cron/cola-automatizaciones` (cron aún sin aplicar).
- Ese cron ejecuta la cola él mismo, por HTTP: no depende de Inngest ni de su cuota. Cada 10 min de 07 a 18 UTC.
  Sí siguen en Inngest los repartos que encolan confirmación y sugerencias.
- Proteger (`COLA_PROTEGIDOS`, privacidad) y retener (`COLA_RETENIDOS`, freno que para también los cobros) van
  aparte: el corte usa solo la protección.
  Antes de soltar una retención, comprobar que ese cron o algún modo está activo.
- Límite conocido: un análisis retirado justo entre aprobar por autonomía y emitir deja esas APROBADAS sin ejecutar;
  revisarlas al proteger.
- Un estudio retenido no tiene barrido diario nuevo de valoraciones ni de confirmación de reservas.

**Replay.** Inngest devuelve la lista que un reparto guardó antes de proteger al estudio. Por eso los repartos vuelven a
filtrar fuera del paso, después de cortar en lotes, y guardan lo descartado en el paso `encolar-tardios`. No cubre los
eventos que ya se habían enviado (esas ejecuciones se traspasan o retiran al arrancar) ni renovaciones, penalizaciones,
conciliadores, review-boost y cierre de gestoría.

## Reparto

| | Quién |
|---|---|
| Despertar (`cola/tick`, `data: {}`), esperar entre reintentos | Inngest |
| Carga (estudio, hora), resultado de cada paso, intentos, plazo, clave de idempotencia | Supabase (`cola_tareas`) |
| Lo que vuelve a Inngest | contadores, segundos hasta el siguiente y `cola_no_disponible` |

Interruptor `COLA_VALORACIONES` (se lee al arrancar; cambiarlo exige redesplegar):
sin definir o cualquier otro valor = como hoy; `on` = se encola; `drenar` = como hoy
y además se vacía lo encolado.

## Equivalencia

| Comportamiento | Hoy | Con la cola | ¿Igual? |
|---|---|---|---|
| Disparo | pg_cron cada 10 min + red cada 12 h | los mismos; el cron despierta además las tareas listas (`cola-tareas-cron.sql`) | Sí |
| Flujo, pasos y textos | función `valoraciones-estudio` | la misma función (`valorarClasesDeEstudio`) | Sí (test) |
| Un paso hecho no se repite | memoria de Inngest | `cola_tareas.pasos` | Sí |
| Reintentos | 3 por paso | 3 por paso (se reinician al avanzar) | Sí |
| Espera entre reintentos | la de Inngest | 30 s, 2 min, 10 min | **Distinta** |
| Concurrencia | 3 estudios | 3 tareas en curso | Sí |
| Evento repetido del mismo estudio | dos ejecuciones; frena la base | una sola tarea viva; frena la base | Mejor |
| Proceso caído | Inngest reintenta | vence el plazo (10 min) y se retoma | **Más lento** |
| Fallo definitivo | `inngest/function.failed` → Sentry | tarea `muerta` + Sentry | Sí; no se ve en Inngest |
| Duración | una invocación por paso | varios pasos por invocación; a los 200 s se aplaza | **Distinta** |
| Clase marcada y caída antes de avisar | se retoma (ver abajo) | igual | Sí |
| Correo y aviso repetidos | reclamación por petición, clave de Resend y `dedup` | los mismos | Sí |

## Cambios que valen en los dos caminos, también apagada

- **Corte, envíos inciertos y oposición** van aparte y valen en los dos caminos:
  [valoraciones-envio.md](valoraciones-envio.md). Aquí, una tarea con algo por conciliar
  queda `muerta` con código `por_conciliar`; la constancia es la de `webhook_events`.

## Qué deja de recibir Inngest (solo con `on`, solo este flujo)

`studioId` en el evento; ids de clases, alumnas y reservas en los resultados **y en
los nombres de los pasos** (`valorar-<clase>-<alumna>`); nombre del estudio y de la
clase; textos de error.

## Confirmación de reservas

Mismo transporte, interruptor propio `COLA_CONFIRMACION`: mismos pasos por las dos vías, una tarea
por estudio. La tarea solo dice el estudio y lee lo que toca al ejecutarse; retomada con la clase ya
empezada, no pide, recuerda ni libera (sí avisa de una plaza ya liberada). El aviso de plaza liberada lleva
clave de idempotencia también con la cola apagada. `cola_recuento` solo sirve para valoraciones.

## Automatizaciones por estudio

`COLA_AUTOMATIZACIONES=on` y `COLA_ESTUDIOS=<id>@AAAA-MM-DD` (primer día por la cola, fecha de Madrid: poner
la de **mañana**). Sin comodín. El resto de estudios sigue por Inngest.

- **No perder el día:** la tarea `id@día` la crea el cron de las 07:00 y, si falla, el de cada 10 min
  hasta las 18:53 UTC (propuesto, sin aplicar). Una muerta se reabre cada hora con sus pasos hechos.
- **No repetir:** la clave del día es única para siempre. Sin tarea de hoy, no se crea si la pasada
  automática de las 07:00 ya dejó registro (primer día o vuelta a `on`); «Ejecutar ahora» no cuenta
  salvo entre las 07:00 y las 07:15 UTC. Cambiar de modo lejos de esa hora.
  Una pasada de Inngest que arranque después de las 07:15 o no deje registro no se detecta: la
  cola volvería a mirar ese día (los ids de envío son los mismos). Una tarea de un día pasado se cierra sin enviar.
- **Volver atrás:** `drenar` (no apagar de golpe): quien ya tiene tarea de hoy la termina en la cola y
  no corre además en Inngest. Al día siguiente se puede quitar la variable.
- Se incluye el recordatorio de pago que ya hacía este flujo; no toca cobros ni renovación.
- WhatsApp no tiene clave de envío: morir entre enviar y registrar puede repetirlo, como hoy.

### Transición de un estudio sin solape

D es el primer día por la cola. Ningún despliegue ni cambio de variable entre las 06:30 y las 07:30 UTC.

0. **Requisitos:** código fusionado, SQL y los dos crons aplicados, CI de base en verde. Si falta
   uno, no se empieza y el estudio sigue entero por Inngest.
1. **D-1, pasadas las 07:30 UTC:** `COLA_AUTOMATIZACIONES=on`, `COLA_ESTUDIOS=<id>@D` y
   redesplegar. Ese día no cambia nada (D aún no ha llegado). Nadie pulsa «Ejecutar ahora» en D
   entre las 07:00 y las 07:15 UTC.
2. **D, antes de las 06:30 UTC:** en el panel de Inngest, cero ejecuciones de
   `automatizaciones-estudio` de ese estudio en cola, en curso o reintentando. Si queda alguna,
   mover D al día siguiente (cambiar la fecha y redesplegar antes de las 06:30).
3. **D, pasadas las 07:15 UTC:** una sola tarea y ninguna ejecución de ese estudio en Inngest.
   ```sql
   select clave, estado, codigo_error from public.cola_tareas
    where tipo = 'automatizaciones' and clave like '<id>@%' order by clave;
   ```

**Drenar (la única vuelta atrás):** `drenar` sin quitar `COLA_ESTUDIOS`, y redesplegar fuera de
la franja. La tarea de hoy acaba en la cola; los demás días vuelven a Inngest. Se quita la variable
al día siguiente, pasadas las 07:30 UTC y con cero filas de ese estudio en `pendiente` o `en_curso`.
Nunca de `on` a apagado. Volver a `on` exige una D nueva, desde el paso 1.

## Pendiente antes de encender

- Una supresión de cualquier ficha del estudio retira la ficha de la tarea en curso: si cae justo
  entre cancelar y guardar el paso, ese aviso de plaza liberada se pierde. Hay que probarlo con base.
- La caducidad y las constancias del SQL propuesto solo cubren valoraciones.
- El cron `cola-automatizaciones` tiene que estar aplicado: sin él no hay reintento del día.
- `cola_encolar_dia`, su índice y la limpieza de claves compuestas **no se han ejecutado**.

## Antes de encender

1. Convertir `cola-tareas.sql`, `cola-tareas-supresion.sql` y `cola-tareas-cron.sql` en
   migraciones y regenerar tipos. Paso propuesto para CI, tras `supabase start`:
   `DB_URL=<base local> docs/sql-propuesto/cola-tareas-pruebas.sh` (antes de las
   migraciones; si la tabla ya existe, no la toca).
2. Aprobar el plazo y activar entonces la purga (abajo).

## Supresión, caducidad y salud (propuesto, sin aplicar)

**Supresión.** Dos disparadores en `socios` (al marcar `borrado_en` y al borrar la
fila) borran sus constancias de envío y llaman a `cola_olvidar_socias` en la misma transacción: quita a la clienta de los
resultados guardados, también en las tareas muertas, y deja `minimizada_en`. A quien
estuviera ejecutando una tarea de ese estudio se le retira la ficha; se retoma al vencer
su plazo (10 min), sin reenviar lo ya enviado. No depende de la aplicación.

Un tercer disparador impide crear después una constancia de quien ya no tiene ficha viva,
aunque el proceso muera antes de purgarla. Al convertirlo en migración hay que ajustar
`supabase/tests/valoraciones-constancia-envio.test.ts`, que usa claves de clientas que no
existen.

**Caducidad (sin purga activa).** `cola_caducar` existe, pero nada la programa. Finalidad: pedir la valoración de
una clase reciente. Con **7 días**, valor de prueba y no política (argumento de la función; en salud,
`COLA_CADUCIDAD_DIAS`; mínimo 2), la tarea
pendiente, a medias o muerta pierde carga y resultados, queda `muerta` con
`caducada_en` y la base impide reactivarla. Las hechas ya no guardan datos.
Excepción: `retener_hasta` + `retener_motivo` (`incidencia` o `reclamacion`); frena la
caducidad, nunca la supresión. Al caducar solo quedan `recuento` (números), tipo, estado, código y fechas; la purga de
esa fila está por decidir.

**Salud.** Cuatro recuentos sin ids: caducadas que no terminaron, muertas sin resolver, paradas más de 24 h y con datos
fuera de plazo. Con los interruptores apagados no consultan.

Cómo conciliar ejecuciones antiguas y trabajos muertos: [cola-interna-conciliar.md](cola-interna-conciliar.md).

Apagada no es invisible: Inngest registra `cola-tick`, que nadie invoca.

## Retirada del SQL, en este orden

El cron y los disparadores dependen de las funciones sin que la base lo registre: borrar
las funciones antes haría fallar el cron de 10 min y **abortaría las supresiones de
fichas**.

1. `cron.unschedule('cola-automatizaciones')` y devolver `valoraciones-pedir` a su definición de la migración `20261122133456`.
2. Quitar `cola_olvidar_al_suprimir` y `cola_olvidar_al_borrar` de `socios`, y
   `cola_constancia_solo_de_vivas` de `webhook_events`.
3. Solo entonces, las funciones. La tabla se conserva.

## Corte

`on` + redesplegar. Lo que ya está en Inngest **sigue ejecutándose en la función
vieja, que no se quita**; no se copia a la cola (copiarlo sí duplicaría). Si los dos
caminos tocan el mismo estudio, `valoracion_pedida_en`, la reclamación por petición
y la del correo dejan pasar a uno solo.

Retirar la función vieja: solo cuando Inngest muestre **cero** ejecuciones
`valoraciones-estudio` en cola o en curso, comprobado, no por fecha. Hasta entonces
esas ejecuciones conservan los identificadores que ya tenían.

## Vuelta atrás

1. `drenar` + redesplegar: lo nuevo va otra vez por eventos y la cola se vacía.
2. Comprobar `select count(*) from cola_tareas where estado in ('pendiente','en_curso')` = 0
   y revisar las `muerta` (una clase marcada a medias no vuelve sola).
3. Quitar la variable. La tabla se conserva.

No pasar de `on` a sin definir: lo encolado quedaría parado.

## Lo que no se ha comprobado

Una versión anterior de `cola-tareas.sql` y sus pruebas pasaron en un PostgreSQL 16 local; el cron
propuesto no se ha ejecutado (necesita `pg_cron` y Vault).
Los disparadores se han probado sobre una tabla `socios` mínima, y la respuesta de PostgREST
ante la tabla ausente (`PGRST205`) solo se ha simulado. El almacén de Supabase sin llamadas reales; `cola-tick` sin ejecutar
en Inngest; `tsc` pasado en los ficheros tocados, no en el proyecto completo. Las simulaciones usan un almacén
en memoria con las mismas reglas.

## Impagos y campañas (apagados)

`COLA_IMPAGOS` y `COLA_CAMPANAS` (`on` | `drenar`), siempre junto a `COLA_ESTUDIOS`. Se ejecuta el mismo cuerpo
que en Inngest; la cola solo cambia quién guarda cada paso.

- **Impagos:** una tarea por estudio y día. Antes de cada cobro se comprueba que el recibo siga vencido: un paso
  cuyo resultado se perdió (supresión de una ficha, plazo vencido) no se vuelve a intentar cobrar.
- **Campañas:** una tarea por campaña. La reserva de `campana_envios` impide repetir un envío.
- Impagos lo despierta `cola-automatizaciones` (07–18 UTC). Campañas tiene además su propio despertador de 24 h
  (`cola-campanas-cron.sql`).
- Automatizaciones e impagos solo se ejecutan de 07:00 a 19:00 UTC (`COLA_FRANJA_UTC`), despierte quien despierte.
  Confirmación y valoraciones no tienen franja.
- El reparto por estudio decide al encolar. Lo que ya está en Inngest termina allí.
- `cola_sin` limpia también `socioId`: sin eso, una supresión no alcanza las lecturas de impagos.
- `COLA_ESTUDIOS` es común: con varios interruptores en `on`, añadir un estudio mueve todos esos flujos a la vez.
- Antes del día D de impagos: cero ejecuciones `dunning-estudio` de ese estudio en Inngest, y ningún despliegue
  ni cambio de variable entre las 08:00 y las 09:30 UTC.

## Sugerencias y sustituciones (apagadas)

`COLA_SUGERENCIAS` y `COLA_SUSTITUCIONES` (`on` | `drenar`), con `COLA_ESTUDIOS`. Mismos cuerpos que en Inngest.

- **Sugerencias:** analizar, ejecutar (incluye cobros y correos) y medir. La medición ya no duerme 3–21 días: cada día
  (14:30 UTC) se crea una tarea por resultado pendiente y solo mide si la ventana pasó. Una ejecución que agota sus
  intentos queda FALLIDA y no se repite.
- **Sustituciones:** recordatorio y avance por candidata, con las mismas esperas; las despierta el cron de 24 h
  (margen de 10 min), así que `cola-campanas-cron.sql` es requisito. Un rechazo encola a la siguiente y despierta.
- `drenar`: lo nuevo va por Inngest y lo encolado termina. Las mediciones pendientes de un estudio que sale de la cola
  no se programan solas en Inngest.
- El día del corte, lo que ya corre en Inngest sigue encadenando allí (siguiente candidata, medición) con sus ids:
  «solo despertadores» se cumple cuando eso termina.
