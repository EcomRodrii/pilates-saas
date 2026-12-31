#!/usr/bin/env node
// Compara supabase/migrations/ con lo que producción dice tener aplicado.
//
// POR QUÉ EXISTE. Mergear un PR no aplica su migración, y aplicar una migración
// no crea su fichero. Las dos cosas han pasado de verdad y las dos han costado
// un crítico:
//   * red_formalizaciones / red_vacantes_candidaturas se mergearon el 14-ago y
//     nunca se aplicaron: 3 días con "Formalizar contratación" devolviendo error
//     y las vacantes fingiendo estar vacías, con la CI en verde todo el tiempo.
//   * embudo_widget_revoca_anon (de seguridad) se aplicó y nunca tuvo fichero:
//     quien reconstruyera desde el repo se la habría dejado por el camino.
//
// POR QUÉ NO `supabase migration list`. El CLI cruza por NÚMERO. Este repo
// arrastra un squash antiguo que dejó ~100 ficheros con la numeración
// divergente, así que por número todo parece roto y el check se ignoraría a la
// semana. Aquí se cruza por NOMBRE, que es la regla de .claude/tentare-os.md.
//
// CUÁNDO CORRE. Después de mergear a main y una vez al día — nunca en un PR: al
// abrirlo, una migración nueva legítimamente todavía no está aplicada, así que
// en PR esto daría rojo siempre.

import { strictEqual as eq, deepStrictEqual as deep } from 'node:assert'
import { appendFileSync, readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

// Divergencias heredadas, verificadas UNA A UNA contra la BD el 2026-08-17 (ver
// PR #1141). Están aquí para que el check falle solo con lo NUEVO: un baseline
// que empieza en cero fallaría el primer día y acabaría desactivado.
//
// Al arreglar una, se borra de aquí. Esta lista solo debería encoger.
const ACEPTADAS = {
  // Aplicadas en producción, sin fichero en el repo. Recuperables del catálogo
  // (`select statements from supabase_migrations.schema_migrations`).
  sinFichero: [
    'res1_lista_espera_respeta_limite_y_solape',
    // «Segundo paso por correo»: salió de aquí el 14-oct-2026. El fichero único se
    // partió en los seis trozos con su versión y su nombre de producción.
  ],
  // Salieron de aquí el 2026-09-22 quince que el check dio por «arregladas» y no
  // lo estaban: el `supabase migration repair` del 2026-09-20 BORRÓ sus filas
  // del registro de producción, así que el check dejó de verlas. Comprobado el
  // mismo día que no se pierde nada: los quince efectos siguen vivos en la BD y
  // todos los reproduce otro fichero del repo, posterior o hermano —
  //   avatars_path_autorizado_revoke_public/_anon_directo → 20260916105914
  //   editar_serie_desde_revoke_anon                    → 20260915094312
  //   mis_estudios_search_path                          → 20260731004517
  //   revoke_anon_rpc_via_public                        → 0076 + 20260731004517
  //   reclamar_webhook_event_reload_schema              → 20260730012417
  //   consentimiento_salud_rls                          → las de condiciones_salud
  //                                                       posteriores (20260914220613)
  //   penalizaciones_indice_recibo_id                   → 20260730225253
  //   reserva_exigir_plan_por_defecto                   → 0121
  //   advisor_fk_lecturas_ficha_salud                   → 20260806102650 (índice _fk)
  //   defaults_protectores_reservas, fix_socios_email_unico_excluye_borrado,
  //   pay5_detector_dobles_cobros, reservar_numero_factura_revoca_anon,
  //   tiene_consentimiento_salud_revoca_anon → sus efectos viven bajo otro
  //   nombre en el registro (mismo criterio, ver `sinAplicar` de abajo).
  // El SQL original de nueve se recuperó de los transcripts de las sesiones que
  // las aplicaron (el `input.query` de cada `apply_migration`), no del catálogo.
  //
  // ⚠️ NUNCA `migration repair --status reverted` para callar este check: no
  // arregla la deriva, borra la única copia del SQL que quedaba en la BD.
  //
  // ⚠️ Esta lista volvió a aparecer completa en main el 2026-09-22 (#2196):
  // otra sesión mergeó una rama bifurcada de ANTES de #2192/#2194, y el merge
  // resucitó sin querer las quince entradas ya retiradas. Si esto vuelve a
  // pasar, no es que la deriva haya reaparecido — es un merge desde una base
  // vieja. Comprobar SIEMPRE contra producción antes de asumir que hay que
  // volver a añadir algo aquí.

  // Ficheros cuyo nombre no aparece en el registro. NINGUNO es un agujero: sus
  // efectos están vivos en producción bajo otro nombre, comprobados de uno en
  // uno (grants de reservar_numero_factura, índice único de socios excluyendo
  // borrado_en, default de reserva_exigir_plan, tiene_consentimiento_salud).
  sinAplicar: [
    // Verificado en producción el 2026-11-29: public.dar_plaza_fija_con_cupo
    // ya cuenta socias únicas y conserva EXECUTE solo para service_role. La
    // migración 20261128140000 aporta ese efecto, pero el catálogo remoto lo
    // registra con otro nombre; no ejecutar `migration repair` para maquillarlo.
    'plaza_fija_aforo_por_clienta',
    // Verificado en producción el 2026-11-28: existen las tres columnas en
    // public.studios y authenticated conserva UPDATE sobre ellas. La deriva es
    // solo del registro de migraciones; no falta el efecto de estas dos DDL.
    'avisos_push_apagados_por_estudio',
    'recordatorios_activables',
    'cadenas_current_rol_fix',
    'ficha_clinica',
    'marca_e_iva',
    'res1_reservar_plaza_respeta_limite_y_solape',
    'studios_gestoria_email',
    // Verificado en producción el 2026-12-03: la función `dar_plaza_fija_con_cupo` ya cuenta personas únicas (sin
    // EXECUTE para anon ni authenticated). Falta solo su nombre en el registro.
    // (`studios_pedir_valoracion_por_email` salió de esta lista: la reconciliación forward-only ya está en el
    // catálogo remoto y el check la da por reconciliada.)
    'plaza_fija_aforo_por_clienta',
  ],
}

// Migraciones mergeadas y SIN APLICAR a propósito, a la espera de que el fundador
// las autorice. No es ACEPTADAS: allí el efecto ya está vivo en producción; aquí
// NO existe, y el código que lo usa tiene que estar apagado.
//
// No se esconden: tienen su propio job («Pendiente de autorización»), que avisa en
// cada ejecución. Y la excepción es estrecha y caduca: solo vale para ESE fichero
// con ESE contenido, y desde el día `caduca` (incluido) vuelve a contar como deriva.
//
// Al aplicarla o retirarla, borra su entrada. Para ampliar el plazo, cambia la fecha
// con el porqué: es una decisión, no un trámite.
export const PENDIENTES_DE_AUTORIZACION = [
  {
    nombre: 'whatsapp_reservas',
    fichero: '20261221100000_whatsapp_reservas.sql',
    sha256: '2094364e6ef61eb2686d18d5bcc866a2254c75364dd611091256305d8b18ba83',
    pr: 3211,
    motivo: 'reservas y pago por WhatsApp, apagadas (WHATSAPP_RESERVAS_ACTIVO); aplicarla requiere autorización expresa',
    caduca: '2027-01-31',
    // Si alguna existe sin que la migración conste, se aplicó a medias o a mano.
    tablas: [
      'whatsapp_identidades', 'whatsapp_vinculaciones', 'whatsapp_conversaciones', 'whatsapp_enlaces_pago', 'whatsapp_salidas', 'whatsapp_servicio_entregados',
    ],
  },
  {
    nombre: 'bonos_combinados_editor_en_todos',
    fichero: '20261231020000_bonos_combinados_editor_en_todos.sql',
    sha256: '884b0ba06369789e2ef5dd0bd36da420455cb94d67afb690148d5834c3e73c1f',
    pr: 3545,
    motivo: 'enciende el editor de bonos combinados en todos los estudios, con la venta cerrada; aplicarla requiere autorización expresa y el código ya desplegado',
    caduca: '2027-01-31',
    // Solo añade una columna a `studios` y cambia valores por defecto: no crea tablas.
    tablas: [],
  },
  {
    nombre: 'no_retirar_al_combinar',
    fichero: '20261231130000_no_retirar_al_combinar.sql',
    sha256: '14d020efd881a5cb01c74c7879a7deb8d25f57d0ce8cfbdfe025f9af1f07154c',
    pr: 3559,
    motivo: 'freno en la base para que convertir en bono combinado no retire una tarifa con la venta cerrada; aplicarla requiere autorización expresa',
    caduca: '2027-01-31',
    // Solo un disparador y su función: no crea tablas.
    tablas: [],
  },
]

// Quita los prefijos de versión. Repetido a propósito: algunos nombres del
// registro llevan DOS ("20260730141838" con nombre "20260731102000_ausencias_…",
// porque apply_migration sella con la hora de aplicarla, no la del fichero).
export function normalizar(nombre) {
  let n = nombre.replace(/\.sql$/, '')
  let antes
  do {
    antes = n
    n = n.replace(/^\d{4,14}_/, '')
  } while (n !== antes)
  return n
}

// Los nombres llegan por la ENTRADA ESTÁNDAR, uno por línea: los vuelca `psql`
// en el workflow. Antes esto llamaba a la Management API con un
// `SUPABASE_ACCESS_TOKEN`, o sea una credencial con control TOTAL del proyecto
// (crear y borrar ramas, aplicar migraciones, leer cualquier tabla) viviendo en
// la CI de un repo público — para leer una lista de nombres.
//
// Ahora se conecta con el rol `deriva_ci` (migr 20260818010000), que solo puede
// hacer SELECT sobre `supabase_migrations.schema_migrations` y nada más. Si esa
// credencial se filtrara, lo que se llevan es el catálogo de nombres de
// migraciones, que ya está en el repo, que es público.
function nombresEnProduccion() {
  let crudo;
  try {
    crudo = readFileSync(0, 'utf8');
  } catch {
    throw new Error('no se pudo leer la entrada estándar; ¿falta el `psql ... |` delante?');
  }
  const nombres = crudo.split('\n').map((l) => l.trim()).filter(Boolean).map(normalizar);
  // Cero filas es imposible en un proyecto real y sí es el síntoma de que la
  // conexión falló en silencio o la query no devolvió nada. Fallar aquí evita el
  // peor desenlace posible: un check que da "todo bien" porque no leyó nada.
  if (nombres.length === 0) {
    throw new Error('producción devolvió CERO migraciones — eso no es "sin deriva", es que no se pudo leer');
  }
  return nombres;
}

// Nombres cuyo fichero vive en un PR ABIERTO pero todavía no en main. Los
// vuelca el workflow (ver el paso "Migraciones que vienen en un PR abierto").
//
// POR QUÉ HACE FALTA. Aquí la migración se aplica a producción ANTES de mergear
// el PR que trae su fichero — es el flujo normal, no un descuido. Durante esa
// ventana, este check corre en main y en cron y ve "aplicada en producción, sin
// fichero en el repo", que es exactamente la firma del fallo que existe para
// cazar. Da rojo por un motivo legítimo, y un check que canta lobo acaba
// ignorado: lo dice el comentario de ACEPTADAS unas líneas más arriba.
//
// POR QUÉ NO UNA VENTANA DE TIEMPO. Se consideró "ignora lo aplicado en las
// últimas N horas". Ciega el check durante N horas pase lo que pase, y aun así
// falla con un PR que tarde más de N en mergearse — que los hay. "Su fichero
// está en un PR abierto" es la señal exacta de EN VUELO, sin ceguera temporal.
//
// Si la variable no llega, no se relaja nada: todo cuenta como fallo, igual que
// antes. La ausencia endurece, nunca ablanda — un check que se vuelve permisivo
// cuando su insumo falla es el mismo agujero que `nombresEnProduccion` ya cierra
// al rechazar una lista vacía.
function nombresEnPRsAbiertos() {
  const crudo = process.env.MIGRACIONES_EN_PRS_ABIERTOS
  if (!crudo) return []
  return crudo.split('\n').map((l) => l.trim()).filter(Boolean).map(normalizar)
}

function nombresEnRepo() {
  return readdirSync(join(RAIZ, 'supabase', 'migrations'))
    .filter((f) => f.endsWith('.sql'))
    .map(normalizar)
}

/** Fichero → sha256 de su contenido, solo de los que comparten nombre con una pendiente. */
function huellasEnRepo(pendientes) {
  const dir = join(RAIZ, 'supabase', 'migrations')
  const nombres = new Set(pendientes.map((p) => p.nombre))
  return Object.fromEntries(readdirSync(dir)
    .filter((f) => f.endsWith('.sql') && nombres.has(normalizar(f)))
    .map((f) => [f, createHash('sha256').update(readFileSync(join(dir, f))).digest('hex')]))
}

/** El día en Madrid, `AAAA-MM-DD`. */
const hoyEnMadrid = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date())

/**
 * Por qué una pendiente YA NO vale como excepción; `null` si sigue valiendo. Dos ficheros con el mismo nombre la anulan: el
 * cruce va por nombre y el segundo quedaría tapado por el permiso del primero.
 */
export function motivoInvalida(pendiente, huellas, hoy) {
  const ficheros = Object.keys(huellas).filter((f) => normalizar(f) === pendiente.nombre)
  if (!ficheros.includes(pendiente.fichero)) return `ya no está el fichero ${pendiente.fichero}`
  if (ficheros.length > 1) return `hay más de un fichero con ese nombre: ${ficheros.sort().join(', ')}`
  if (huellas[pendiente.fichero] !== pendiente.sha256) return 'el contenido del fichero ha cambiado desde que se anotó'
  if (hoy >= pendiente.caduca) return `el plazo para decidir terminó el ${pendiente.caduca}`
  return null
}

/** El job «Pendiente de autorización»: qué sigue esperando (avisos) y qué obliga a actuar (errores). */
export function revisarPendientes(pendientes, { huellas, migraciones, tablas, hoy }) {
  const avisos = []
  const errores = []
  for (const p of pendientes) {
    if (migraciones.includes(p.nombre)) {
      avisos.push(`${p.nombre}: ya consta aplicada. Borra su entrada de PENDIENTES_DE_AUTORIZACION.`)
      continue
    }
    const invalida = motivoInvalida(p, huellas, hoy)
    if (invalida) errores.push(`${p.nombre} (#${p.pr}): ${invalida}.`)
    const aMedias = p.tablas.filter((t) => tablas.includes(t))
    if (aMedias.length) errores.push(`${p.nombre} (#${p.pr}): no consta aplicada, pero en producción ya existe ${aMedias.join(', ')}.`)
    if (!invalida && !aMedias.length) {
      avisos.push(`${p.nombre} (#${p.pr}) sigue sin aplicar: ${p.motivo}. Hay que decidir antes del ${p.caduca}.`)
    }
  }
  return { avisos, errores }
}

function autocomprobacion() {
  eq(normalizar('0042_sustituciones_agotada.sql'), 'sustituciones_agotada')
  eq(normalizar('20260814124844_widget_eventos.sql'), 'widget_eventos')
  // El caso de los dos prefijos, que es el que rompe un strip de una pasada:
  eq(normalizar('20260731102000_ausencias_solo_propia_instructor'), 'ausencias_solo_propia_instructor')
  eq(normalizar('20260726124520_0104_aceptacion_origen'), 'aceptacion_origen')
  // Un nombre ya limpio no se toca:
  eq(normalizar('base'), 'base')
  deep(diferencia(['a', 'b'], ['b', 'c']), { sinAplicar: ['a'], sinFichero: ['c'] })
  // Lo que de verdad importa: que el baseline silencie lo heredado y NO lo nuevo.
  // Un check que no puede ponerse rojo no sirve de nada.
  const base = { sinAplicar: ['vieja_sin_aplicar'], sinFichero: ['vieja_fantasma'] }
  const enPaz = veredicto(['comun', 'vieja_sin_aplicar'], ['comun', 'vieja_fantasma'], base)
  deep([enPaz.nuevasSinAplicar, enPaz.nuevasSinFichero, enPaz.arregladas], [[], [], []])
  eq(enPaz.heredadas, 2)

  // Los dos fallos que este check existe para cazar:
  const mergeadaSinAplicar = veredicto(
    ['comun', 'vieja_sin_aplicar', 'red_formalizaciones'],
    ['comun', 'vieja_fantasma'],
    base,
  )
  deep(mergeadaSinAplicar.nuevasSinAplicar, ['red_formalizaciones'])
  const fantasmaNueva = veredicto(
    ['comun', 'vieja_sin_aplicar'],
    ['comun', 'vieja_fantasma', 'embudo_widget_revoca_anon'],
    base,
  )
  deep(fantasmaNueva.nuevasSinFichero, ['embudo_widget_revoca_anon'])

  // EN VUELO: aplicada en producción, sin fichero en main, pero su fichero viene
  // en un PR abierto. No falla — es el flujo normal a mitad de camino.
  const enVuelo = veredicto(
    ['comun', 'vieja_sin_aplicar'],
    ['comun', 'vieja_fantasma', 'prueba_gratuita_local_sin_tarjeta'],
    base,
    ['prueba_gratuita_local_sin_tarjeta'],
  )
  deep(enVuelo.nuevasSinFichero, [])
  deep(enVuelo.enVuelo, ['prueba_gratuita_local_sin_tarjeta'])

  // Lo que NO puede pasar: que el nuevo insumo apague el check. Sin PRs, la
  // misma migración vuelve a ser un fallo.
  const sinPRs = veredicto(
    ['comun', 'vieja_sin_aplicar'],
    ['comun', 'vieja_fantasma', 'prueba_gratuita_local_sin_tarjeta'],
    base,
    [],
  )
  deep(sinPRs.nuevasSinFichero, ['prueba_gratuita_local_sin_tarjeta'])

  // Y que el indulto NO se extienda al otro sentido: una migración mergeada y
  // sin aplicar sigue fallando aunque su nombre ande por un PR abierto. Ahí el
  // código ya puede estar desplegado contra un esquema que no existe.
  const mergeadaYEnPR = veredicto(
    ['comun', 'vieja_sin_aplicar', 'red_formalizaciones'],
    ['comun', 'vieja_fantasma'],
    base,
    ['red_formalizaciones'],
  )
  deep(mergeadaYEnPR.nuevasSinAplicar, ['red_formalizaciones'])

  // Y que arreglar una divergencia heredada avise en vez de fallar:
  const arreglada = veredicto(['comun', 'vieja_sin_aplicar'], ['comun', 'vieja_fantasma', 'vieja_sin_aplicar'], base)
  deep(arreglada.arregladas, ['vieja_sin_aplicar'])
  deep(arreglada.nuevasSinFichero, [])

  // La deriva real no queda silenciada hasta que el catálogo remoto registra
  // la migración forward-only que repone el DDL que faltaba.
  // Con base propia y vacía: la lista ACEPTADAS real ya acepta este nombre, y
  // usarla aquí hacía que la prueba dependiera de la deriva aceptada de hoy.
  const sinBase = { sinAplicar: [], sinFichero: [] }
  const antesDeReconciliar = veredicto(
    ['studios_pedir_valoracion_por_email', 'reconciliar_preferencia_email_valoracion'], [], sinBase,
  )
  deep(antesDeReconciliar.nuevasSinAplicar, ['reconciliar_preferencia_email_valoracion', 'studios_pedir_valoracion_por_email'])
  const efectoRepuesto = veredicto(
    ['studios_pedir_valoracion_por_email', 'reconciliar_preferencia_email_valoracion'],
    ['reconciliar_preferencia_email_valoracion'],
    sinBase,
  )
  deep(efectoRepuesto.nuevasSinAplicar, [])
  deep(efectoRepuesto.reconciliadas, ['studios_pedir_valoracion_por_email'])

  console.log('autocomprobación OK')
}

export function diferencia(repo, prod) {
  const enProd = new Set(prod)
  const enRepo = new Set(repo)
  return {
    sinAplicar: [...enRepo].filter((n) => !enProd.has(n)).sort(),
    sinFichero: [...enProd].filter((n) => !enRepo.has(n)).sort(),
  }
}

const nuevas = (encontradas, aceptadas) => encontradas.filter((n) => !aceptadas.includes(n))

// El nombre histórico solo queda reconciliado cuando el catálogo remoto confirma
// la migración forward-only que restaura su efecto. Mientras tanto el check sigue rojo.
const RECONCILIACIONES = {
  studios_pedir_valoracion_por_email: 'reconciliar_preferencia_email_valoracion',
}

// Toda la decisión, sin red ni proceso: es lo único con lógica, así que es lo
// único que hay que poder probar.
// `pendientes`: nombres con una excepción VIGENTE (`motivoInvalida` = null). Solo
// perdona «sin aplicar»; en el otro sentido no tiene efecto.
export function veredicto(repo, prod, aceptadas = ACEPTADAS, enPRs = [], pendientes = []) {
  const { sinAplicar, sinFichero } = diferencia(repo, prod)
  const reconciliadas = Object.entries(RECONCILIACIONES)
    .filter(([historica, forward]) => sinAplicar.includes(historica) && prod.includes(forward))
    .map(([historica]) => historica)
  const pendientesTrasReconciliar = sinAplicar.filter((n) => !reconciliadas.includes(n))
  // Aplicada, sin fichero en main, pero SU FICHERO VIENE EN UN PR ABIERTO: eso
  // no es deriva, es el flujo normal a mitad de camino. Se informa y no se
  // falla. Solo aplica en este sentido: una migración mergeada y sin aplicar
  // sigue siendo un fallo duro aunque ande en un PR — ahí el código ya puede
  // estar desplegado contra un esquema que no existe.
  const enVuelo = nuevas(sinFichero, aceptadas.sinFichero).filter((n) => enPRs.includes(n))
  return {
    nuevasSinAplicar: nuevas(pendientesTrasReconciliar, aceptadas.sinAplicar).filter((n) => !pendientes.includes(n)),
    pendientesDeAutorizacion: pendientesTrasReconciliar.filter((n) => pendientes.includes(n)),
    nuevasSinFichero: nuevas(sinFichero, aceptadas.sinFichero).filter((n) => !enPRs.includes(n)),
    enVuelo,
    heredadas: sinAplicar.length + sinFichero.length,
    // Una aceptada que ya no aparece es una divergencia ARREGLADA. Se avisa sin
    // fallar: que a nadie le toque pelearse con el check por hacer lo correcto.
    arregladas: [
      ...aceptadas.sinAplicar.filter((n) => !pendientesTrasReconciliar.includes(n)),
      ...aceptadas.sinFichero.filter((n) => !sinFichero.includes(n)),
    ],
    reconciliadas,
  }
}

// Entrada: `migracion:<nombre>` y `tabla:<nombre>`, una por línea.
function mainPendientes() {
  const lineas = readFileSync(0, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
  const de = (tipo) => lineas.filter((l) => l.startsWith(`${tipo}:`)).map((l) => l.slice(tipo.length + 1))
  const migraciones = de('migracion').map(normalizar)
  const tablas = de('tabla')
  // Igual que en `nombresEnProduccion`: cero filas es que no se pudo leer, no que esté todo bien.
  if (!migraciones.length || !tablas.length) throw new Error('producción no devolvió migraciones o tablas: no se pudo leer')

  const { avisos, errores } = revisarPendientes(PENDIENTES_DE_AUTORIZACION, {
    huellas: huellasEnRepo(PENDIENTES_DE_AUTORIZACION), migraciones, tablas, hoy: hoyEnMadrid(),
  })
  // `::warning::` y `::error::` salen en la portada del run, no solo en el log.
  for (const a of avisos) console.log(`::warning title=Migración pendiente de autorización::${a}`)
  for (const e of errores) console.log(`::error title=Migración pendiente de autorización::${e}`)
  if (!avisos.length && !errores.length) console.log('Ninguna migración pendiente de autorización.')
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lista = [...errores.map((e) => `- ❌ ${e}`), ...avisos.map((a) => `- ⚠️ ${a}`)]
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Migraciones pendientes de autorización\n\n${lista.join('\n') || 'Ninguna.'}\n`)
  }
  if (errores.length) process.exitCode = 1
}

async function main() {
  if (process.argv.includes('--autocomprobacion')) return autocomprobacion()
  if (process.argv.includes('--pendientes')) return mainPendientes()

  const huellas = huellasEnRepo(PENDIENTES_DE_AUTORIZACION)
  const hoy = hoyEnMadrid()
  const {
    nuevasSinAplicar, nuevasSinFichero, heredadas, arregladas, enVuelo, reconciliadas, pendientesDeAutorizacion,
  } = veredicto(
    nombresEnRepo(),
    nombresEnProduccion(),
    ACEPTADAS,
    nombresEnPRsAbiertos(),
    PENDIENTES_DE_AUTORIZACION.filter((p) => motivoInvalida(p, huellas, hoy) === null).map((p) => p.nombre),
  )

  if (pendientesDeAutorizacion.length) {
    console.log(
      `Sin aplicar a propósito, pendientes de autorización (ver el job «Pendiente de autorización»):\n  ${pendientesDeAutorizacion.join('\n  ')}\n`,
    )
  }

  if (enVuelo.length) {
    console.log(
      `Aplicadas en producción y con su fichero en un PR abierto (normal, no es deriva):\n  ${enVuelo.join('\n  ')}\n`,
    )
  }

  if (arregladas.length) {
    console.log(`Arregladas desde el último baseline (bórralas de ACEPTADAS):\n  ${arregladas.join('\n  ')}\n`)
  }

  if (reconciliadas.length) {
    console.log(`Efecto histórico confirmado por migración forward-only:\n  ${reconciliadas.join('\n  ')}\n`)
  }

  if (!nuevasSinAplicar.length && !nuevasSinFichero.length) {
    console.log(`Sin deriva nueva. ${heredadas} divergencias heredadas conocidas.`)
    return
  }

  if (nuevasSinAplicar.length) {
    console.error(
      'MIGRACIONES EN EL REPO QUE PRODUCCIÓN NO TIENE APLICADAS.\n' +
        'Mergear no aplica. Si el código que las necesita ya está desplegado, está roto AHORA:\n' +
        nuevasSinAplicar.map((n) => `  - ${n}`).join('\n') +
        '\n',
    )
  }
  if (nuevasSinFichero.length) {
    console.error(
      'APLICADAS EN PRODUCCIÓN Y SIN FICHERO EN EL REPO.\n' +
        'Se pierden en cuanto alguien reconstruya la BD desde el repo. Recupéralas con\n' +
        '`select statements from supabase_migrations.schema_migrations where name = ...`:\n' +
        nuevasSinFichero.map((n) => `  - ${n}`).join('\n') +
        '\n',
    )
  }
  console.error(
    'Si una de éstas es deriva heredada y no un fallo real, verifica su EFECTO en la BD\n' +
      '(no su nombre) y añádela a ACEPTADAS en este mismo fichero, con el porqué.',
  )
  process.exitCode = 1
}

// Solo al ejecutarlo directo: así el módulo se puede importar para probar
// `normalizar`/`diferencia` sin pedir token ni salir a la red.
if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
