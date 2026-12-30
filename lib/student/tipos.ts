// Modelo de dominio de la Student PWA.
//
// LITERAL de `types/index.ts` del paquete de diseño: es el contrato que las 21
// pantallas dan por bueno, así que se copia sin retocar. Traducir de las filas
// reales de Supabase a ESTOS tipos es trabajo del adaptador (lib/student/datos.ts),
// no de las pantallas.
//
// Lo que NO está aquí y el backend sí tiene —recuperaciones, plazas fijas,
// penalizaciones, citas 1:1, retos, comunidad— se añade cuando su pantalla
// entre, no antes.

export type Disciplina = 'Pilates' | 'Yoga';

export interface StudioConfig {
  slug: string; nombre: string; ciudad: string; direccion: string;
  logoUrl: string | null;
  /** El símbolo del estudio (su favicon, preparado al subirlo): cuadrado, con el dibujo ocupando
   *  el lienzo. Es la marca compacta junto a su nombre. `null` = no ha subido; se usa el logo. */
  iconoMarcaUrl: string | null;
  fotoPortada: string;
  telefono: string; email: string; disciplinas: Disciplina[];
  politicaCancelacionHoras: number; soportaListaEspera: boolean;
  /** El estudio devuelve la sesión del bono también a quien cancela fuera de plazo. */
  devuelveBonoTarde: boolean;
  /** El estudio deja pedir plaza fija / una pausa desde la app. Solo decide si se enseña el botón:
   *  la puerta de verdad es `/api/public/plaza-fija`. Ausente = no. */
  puedePedirPlazaFija?: boolean;
  puedePedirPausa?: boolean;
  /** El estudio aprueba solo las clases fijas que pasan sus reglas: la app no promete «tu estudio tiene que confirmarla». Ausente = no. */
  plazaFijaAutomatica?: boolean;
  /** El estudio pide sus «Datos extra» en la app antes de dejarla usar. Ausente = no. */
  pideDatosExtra?: boolean;
  /** El estudio usa el control de acceso con QR: la alumna ve su QR en Perfil. */
  qrAcceso?: boolean;
  /** El estudio muestra «On Demand» en la app: decide solo si hay pestaña. Ausente = no. */
  ondemandActivo?: boolean;
  /** Opening OS: fecha de apertura si la apertura suave está puesta. Solo etiqueta; decide el servidor. */
  aperturaSuaveHasta?: string | null;
  /** Cómo llama el estudio a sus créditos. `null` = el nombre por defecto. */
  creditosNombre: string | null;
  /** Lema corto bajo el nombre, en la cabecera sobre el héroe. `null` = no se pinta. */
  lema: string | null;
  /** Frase en vertical al costado del héroe de Inicio. `null` = no se pinta. */
  fraseHeroe: string | null;
  /** Frase que se pinta con la manuscrita. `null` = no se pinta la tarjeta. */
  fraseManuscrita: string | null;
  /** Línea bajo el saludo. `null` = la del producto, no un hueco. */
  subtituloHeroe: string | null;
  /** Titular de la pantalla de entrada. Vacío = el del producto, no un hueco. */
  tituloAcceso: string | null;
  /** Normas del centro, una por línea. `null`/ausente = la app no pinta la sección. */
  normasTexto?: string | null;
  avisoLegal?: string | null;
  politicaDevoluciones?: string | null;
  /** «Tu progreso esta semana» en Inicio. Ausente = sale (lo de siempre). */
  muestraProgreso?: boolean;
  /** La app pide valorar la última clase (Inicio y reserva). Ausente = se pide. */
  pideValoracion?: boolean;
  tema: Record<string, string>;
}

export interface Alumna {
  id: string; nombre: string; apellidos: string; email: string; telefono?: string; fotoUrl?: string | null; objetivoClasesMes?: number | null;
  /** Para «Alumna»/«Alumno de X» (`trato`). `null`/ausente = sin decir: femenino, lo de siempre. */
  genero?: import('../genero.ts').Genero | null;
}

/**
 * Si ya ha pasado algo con ella en el estudio (P03): lo que decide la bienvenida de la recién llegada. Sale del payload
 * (`huellaDeLaSocia`); `null` = no se sabe (sin ficha, o el payload llegó incompleto) y entonces no se afirma nada.
 */
export interface HuellaSocia {
  /** Reservas no canceladas (las de lista de espera y pendientes de aprobar cuentan). */
  reservasNoCanceladas: number;
  /** Suscripciones en cualquier estado (bono o cuota, viva o no). */
  suscripciones: number;
  /** Clases fijas en cualquier estado. */
  plazasFijas: number;
  recuperaciones: number;
  /** Citas no canceladas. */
  citas: number;
  /** `socios.fecha_alta`. Ojo: en las importadas sin fecha es la de la importación. */
  fechaAlta: string | null;
}

export interface Instructora {
  id: string; nombre: string; iniciales: string; fotoUrl: string | null; especialidades: string[];
  /** Media, solo con ≥5 votos (ver mapeo). */
  rating?: number;
  /** Cuántas valoraciones respaldan la media. */
  valoraciones?: number;
  bio?: string;
}

export type NivelClase = 'Todos' | 'Iniciación' | 'Medio' | 'Avanzado';

export interface Clase {
  id: string;
  /** Tipo de clase (Reformer, Mat…): es la unidad de «favorita». */
  tipoClaseId: string;
  /**
   * Puesto de su tipo en el orden que decidió el estudio (`ordenarTipos`), para
   * que los filtros por tipo salgan en ese orden y no en el de la primera
   * clase de cada uno. Opcional: ausente va al final.
   */
  tipoOrden?: number;
  /** Ventana de cancelación propia de este tipo de clase; `null` = la del estudio. */
  ventanaCancelacionHoras: number | null;
  /**
   * Lo que su estudio le cobraría por cancelar tarde ESTA clase (`penalizacionTardiaQueSeCobraria`):
   * `null`/ausente = nada. Solo para avisar antes de confirmar: quien cobra es el servidor.
   */
  penalizacionTardiaEur?: number | null;
  /** Hasta cuántas horas antes del inicio se cobraría (`horasDeCobroTardio`); `null` = nunca. */
  penalizacionTardiaHoras?: number | null;
  /** Minutos para aceptar la plaza liberada de su lista de espera; 0/ausente = entra sola. */
  plazoEsperaMin?: number;
  /**
   * Cuándo se abre la reserva de esta clase (ISO), con los días del tipo o del
   * estudio y la hora fija del estudio; `null`/ausente = sin límite. Es el
   * INSTANTE, no «si ya está abierta»: eso lo decide la pantalla con su reloj
   * (`useAunNoAbre`). Quien manda es el servidor.
   */
  seAbreEl?: string | null;
  /**
   * Cuándo se CIERRA la reserva por la antelación mínima (ISO): el inicio menos los minutos del tipo o, si el tipo no
   * los fija, los del estudio. `null`/ausente = sin antelación mínima. La misma cuenta que `puedeReservarPorVentanaMinima`
   * en el servidor, que es quien decide; aquí solo sirve para no OFRECER reservar una clase ya cerrada.
   */
  cierraEl?: string | null;
  /**
   * ¿Este tipo de clase admite lista de espera? `null` = lo que diga el estudio.
   *
   * ⚠️ Es una de las cuatro reglas de reserva sobrescribibles por tipo (migr
   * `20260730152516`), y el servidor ya la resuelve con `heredaOverride` antes
   * de llamar a `reservar_plaza`. La app solo conocía la del ESTUDIO, así que en
   * un tipo que la prohíba dentro de un estudio que la permite le ofrecía a la
   * alumna «apuntarme a la lista de espera» sobre una clase llena — y el
   * servidor lo habría rechazado.
   */
  permiteListaEspera: boolean | null;
  /**
   * Créditos que da asistir a ESTA clase; `null` = no da ninguno. Hoy es la
   * regla del estudio para todas las clases (`ASISTENCIA_CLASE`); vive en la
   * clase y no en el estudio para que un importe por tipo no cambie las
   * pantallas.
   */
  creditosAlAsistir?: number | null;
  fecha: string;            // ISO date YYYY-MM-DD
  hora: string;             // HH:mm
  duracionMin: number;
  /**
   * Los INSTANTES de la sesión, tal como vienen del payload (`sesiones.inicio` /
   * `sesiones.fin`, columnas reales con zona).
   *
   * ⚠️ Existen aparte de `fecha`/`hora`/`duracionMin` y no en su lugar: esos tres
   * son para PINTAR («mar 12 · 10:00 · 50 min») y la proyección los deja ya
   * formateados en la zona del estudio. Estos dos son para COMPARAR con el reloj
   * —«¿esta clase se está dando ahora?»— y para eso una cadena `'2026-08-12'` +
   * `'10:00'` obliga a reconstruir un `Date` en la zona del navegador, que es
   * justo la suposición que este repo ya arrastra en dos sitios
   * (`lib/student/enlaces-clase.ts`, `maquina-reserva.ts`) y que se rompe con una
   * alumna de viaje o con el móvil mal configurado.
   */
  inicio: string;           // ISO instant
  fin: string;              // ISO instant
  nombre: string;
  tipo: string;             // Reformer · Mat · Yoga Flow…
  disciplina: Disciplina;
  nivel: NivelClase;
  instructoraId: string;
  /**
   * Color del tipo de clase. Es obligatorio en `tipos_clase` y la propietaria
   * lo elige; hasta ahora la app de la alumna no lo usaba en ninguna parte.
   * Es la identidad de la clase cuando no hay logo.
   */
  color: string;
  sala: string;
  /**
   * Id de la sala. `sala` es solo su NOMBRE, y con un nombre no se pueden
   * buscar los huecos de esa sala: `spots` los cuelga de `salaId`.
   */
  salaId: string;
  capacidad: number;
  plazasLibres: number;
  precioSuelto: number;     // € si no hay bono
  /** `true` si el estudio NO vende clases sueltas — distinto de «cuesta 0 €». */
  sinPrecioSuelto?: boolean;
  /** El precio propio de la sesión (`sesiones.precio_puntual`), en crudo. `null` = el de su tarifa. */
  precioPuntual?: number | null;
  /**
   * ¿Exige plan o bono para reservar esta clase? Ya resuelto como el servidor (tipo ?? estudio, y que haya algo que
   * contratar). `null`/ausente = no se sabe: se reserva como siempre y decide el servidor.
   */
  exigePlan?: boolean | null;
  /**
   * Banner ancho de la cabecera. Hereda: tipo de clase → sala → la por defecto de su familia
   * (`imagenDeClase`). Nunca la portada del estudio.
   */
  fotoUrl: string;
  /**
   * La foto PROPIA para la miniatura del horario (P11): la del tipo de clase o, si no, la de su sala, nunca una de por
   * defecto ni la del estudio (`fotoPropia`). Ausente = sin foto propia: la fila pinta el logo o el color.
   */
  fotoPropiaUrl?: string;
  /** El estudio aprueba cada reserva de esta clase (`requiere_aprobacion`, el tipo ?? el estudio). Lo decide el servidor. */
  requiereAprobacion?: boolean;
  /** La clase exige que el estudio autorice a la alumna (`requiere_autorizacion`), y la app no sabe si lo está. */
  requiereAutorizacion?: boolean;
  /** Su sala tiene sitios que elegir: reservar con sitio solo se hace desde la ficha. */
  salaConSitios?: boolean;
  /**
   * Logo CUADRADO del tipo de clase, para la fila del horario.
   *
   * No hereda de nada, a diferencia de `fotoUrl`: un logo identifica a la
   * clase, así que el del estudio o el de la sala no valdrían — se vería el
   * mismo icono en todas las filas, que es peor que no ver ninguno.
   * `undefined` = esta clase no tiene logo y la fila se pinta como siempre.
   */
  logoUrl?: string;
  descripcion?: string;
  /** Objetivos del tipo de clase (lista fija de `lib/reservar/objetivos.ts`), ya limpios. Vacío = sin declarar. */
  objetivos?: string[];
}

/** Disponibilidad tal y como la ve la alumna (derivada de Clase + sus reservas). */
export type Disponibilidad = 'disponible' | 'pocas' | 'completa' | 'lista-espera' | 'por-aprobar' | 'reservada' | 'no-disponible';

export type EstadoReserva = 'confirmada' | 'cancelada' | 'asistida' | 'no-asistida' | 'en-espera';

export interface Reserva {
  id: string; claseId: string; alumnaId: string; estado: EstadoReserva;
  creadaEn: string;
  /** Cancelada fuera de plazo que sigue contando para el tope de su cuota. */
  gastaClase?: boolean;
  /** Qué pasó con la sesión de una cancelada, ya en palabras (lo decide el servidor). */
  desenlace?: string;
  /** El bono que la pagó (`reservas.bono_suscripcion_id`); `null`/ausente = no se sabe (ver la nota de abajo). */
  bonoId?: string | null;
  /** La pagó una compra anterior a la que hoy tiene ese mismo bono: cancelarla no devuelve sesión. */
  bonoCicloAnterior?: boolean;
  /**
   * ⚠️ Con qué se pagó: lo guarda `reservas.bono_suscripcion_id`, que escribe `reservar_plaza` al consumir el bono en
   * su misma transacción (motor de derechos, 2-oct-2026), y viaja en el payload (`mapReserva.bonoSuscripcionId`).
   * Este comentario decía lo contrario («`reservas` no guarda con qué se pagó»): era verdad antes del motor y dejó de
   * serlo. Ojo con dos casos en los que llega `null` sin que signifique «no pagó con bono»: las reservas IMPORTADAS y
   * las anteriores al rastreo. Nunca se deduce: si no está, no se sabe.
   */
  posicionEspera?: number;
  /** `en-espera` que en realidad espera el visto bueno del estudio: ni tiene plaza ni está en la cola. */
  porAprobar?: boolean;
  /** `no-asistida` que cerró el sistema sin pasar lista: «Sin comprobar», no «No asistió» (`lib/asistencia/sin-comprobar.ts`). */
  sinComprobar?: boolean;
  /**
   * P-5 (auditoría 23ª pasada): si no es `undefined` y `estado === 'en-espera'`,
   * hay una oferta de plaza viva hasta esta hora ISO — hay que aceptarla o se
   * pierde el sitio entero (no se reordena "al final de la cola", lo decide el
   * servidor). `undefined` = en cola normal, sin oferta.
   */
  ofertaExpiraEn?: string;
}

/**
 * `pausado` y `cancelado` son de la SUSCRIPCIÓN (`PAUSADA`/`CANCELADA`): antes caían los dos en `expirado`, y una cuota
 * en pausa salía «Expirado» y una cancelada con fecha futura decía «caducó <fecha que aún no ha llegado>».
 */
export type EstadoBono = 'activo' | 'agotado' | 'expirado' | 'pausado' | 'cancelado';
/** El tipo del plan: `MENSUAL` es una cuota; `BONO` y `PUNTUAL`, sesiones que se gastan. */
export type TipoPlanBono = 'MENSUAL' | 'BONO' | 'PUNTUAL';
export interface Bono {
  id: string; nombre: string;
  /**
   * ⚠️ El SALDO REAL: `max(sesiones del plan, restantes)`, de modo que totales − usados = restantes siempre. Renovar
   * un bono SUMA al mismo (`renovar_bono_idempotente`), y con «totales = sesiones del plan» un bono de 8 con 11 se
   * pintaba como 8. «De cuántas» no sale de aquí: sale de `saldoBono` (lib/student/saldo-bono.ts). `Infinity` = sin
   * límite.
   */
  creditosTotales: number; creditosUsados: number;
  /** Venta anticipada: comprada pero sin empezar; hasta ese día no cubre ninguna clase. */
  empiezaEl?: string;
  compradoEn: string; expiraEn: string | null; estado: EstadoBono; precio: number;
  /** Tipos de clase que cubre. Vacío = todos (misma regla que el servidor). */
  tiposClaseIds?: string[];
  /** Clases por semana que permite su plan (una cuota «2 clases/semana»). `null`/ausente = sin tope. */
  limiteSemanal?: number | null;
  /** Cuota con sesiones por actividad (`planes_tarifa.reparto_sesiones`). `null`/ausente = cuota normal. */
  reparto?: { id: string; sesiones: number; tipos: string[] }[] | null;
  /** Bono combinado: su saldo por actividad, con el nombre ya escrito. Ausente = un bono de un solo saldo. */
  bolsas?: (import('../types.ts').Bolsa & { actividades: string })[];
  /** Bono combinado, también uno importado ya terminado o de una tarifa que ahora reparte: no se renueva, se compra otro. */
  pagoUnico?: boolean;
  /** El estado de la compra tal cual (`ACTIVA` aunque esté agotada o vencida): por él elige el servidor cuál se renueva. */
  estadoCompra?: string;
  /** Clases por MES NATURAL que permite su cuota mensual. `null`/ausente = sin máximo al mes. */
  limiteMensual?: number | null;
  /**
   * Topes por actividad de su plan (`plan_tipos_clase.limite_semanal`), por id de tipo de clase. Solo los de verdad
   * (> 0): un tipo sin tope no aparece. Vacío/ausente = sin topes por actividad.
   */
  limitePorTipo?: Record<string, number>;
  /** Cuota cuya tarifa hace que cancelar fuera de plazo gaste la clase. Ausente = no la gasta. */
  gastaClaseSiCancelaTarde?: boolean;
  /** Tipo de su plan. `null`/ausente = no se sabe (sin plan o un tipo desconocido): ver `esCuota`. */
  tipoPlan?: TipoPlanBono | null;
  /** La suscripción está cancelada, también si además ya venció (`estado` entonces dice «expirado»). */
  cancelada?: boolean;
  /** Sesiones que trae su plan (`planes_tarifa.sesiones`). `null`/ausente = sin límite o sin plan. */
  sesionesDelPlan?: number | null;
  /**
   * Se ha renovado alguna vez (tiene un recibo `es_renovacion`). Renovar SUMA al mismo bono, así que desde la primera
   * renovación «de M» ya no es verdad: con 3 del ciclo anterior y 8 nuevas no quedan «11 de 8».
   */
  renovado?: boolean;  /** Termina en su fecha de fin y NO se renueva (`suscripciones.baja_al_vencer`). Sin él, no se afirma ninguna de las dos. */
  bajaAlVencer?: boolean;
  /** Lo que pagó por clase, solo cuando es verdad (`precioPorClaseDe`, lib/student/mapeo.ts). `null`/ausente = no se dice. */
  precioPorClase?: number | null;
}

/**
 * `pending` y `processing` NO son lo mismo, y colapsarlos mentía:
 *   · `pending`    — recibo emitido y todavía sin cobrar. Nadie está cobrando
 *                    nada; o lo cobra el estudio, o lo reintenta el dunning.
 *   · `processing` — adeudo EN VUELO (SEPA). El banco puede devolverlo.
 */
// ⚠️ `refunded` es «devuelto POR EL BANCO» (se sigue debiendo), no un reembolso.
// El dinero que el estudio le devolvió a la alumna es `reimbursed` (F0, 1-oct-2026).
export type EstadoPago = 'pending' | 'processing' | 'success' | 'failed' | 'cancelled' | 'refunded' | 'reimbursed';
export interface Pago {
  id: string; concepto: string; importe: number; fecha: string; estado: EstadoPago; metodo: string; bonoId?: string;
  /** El cargo tuvo una disputa: no cuenta como cuota sin pagar. */
  disputado?: boolean;
  /** La cuota la dio de baja alguien con este recibo vivo: no es la baja automática por impago. */
  trasBaja?: boolean;
  /**
   * Quién cobra este recibo, si lo debe (`lib/billing/cobro-recibo-alumna.ts`, lo decide el servidor): `APP` = lo puede
   * pagar ella desde la app. Ausente = no lo debe, o el servidor no lo ha podido saber: no se ofrece pagar nada.
   */
  cobro?: import('../billing/cobro-recibo-alumna.ts').CobroDeReciboAlumna;
  /** `recibos.fecha_vencimiento` (YYYY-MM-DD), si la tiene. */
  vence?: string | null;
}

export interface Notificacion {
  id: string; tipo: 'plaza-liberada' | 'recordatorio' | 'bono' | 'estudio' | 'valorar' | 'atencion'; titulo: string; cuerpo: string; fecha: string; leida: boolean; enlace?: string;
  /** La categoría con la que la guardó el motor (`reservas`, `clases`, `pagos`…): decide su filtro. */
  categoria?: string | null;
  /** El tipo de evento del catálogo (`reserva.oferta_lista_espera`…): decide su icono y su botón. */
  evento?: string | null;
  /** La clase de la que habla, si es de una clase. */
  sesionId?: string | null;
}

/** Todo lo que la alumna ve de gamificación (lib/student/gamificacion.ts). */
export interface GamificacionVista {
  /** `false` = el estudio no la usa: no se pinta nada. */
  hay: boolean;
  saldo: number; totalGanado: number; totalCanjeado: number;
  /** Días que faltan para que caduque el saldo, solo si queda poco. `null` = no avisar. */
  diasParaCaducar: number | null;
  nivel: import('./gamificacion.ts').NivelVista;
  logros: import('./gamificacion.ts').LogroVista[];
  retos: import('./gamificacion.ts').RetoVista[];
  recompensas: import('./gamificacion.ts').RecompensaVista[];
  /**
   * Sus canjes, lo pendiente primero.
   *
   * Es la mitad que faltaba: el catálogo dice qué PUEDE canjear, esto dice qué
   * canjeó ya y en qué estado está. Sin ello, después de pulsar solo quedaba un
   * aviso que se desvanece — y quien no ve resultado, vuelve a pulsar.
   */
  canjes: import('./gamificacion.ts').CanjeVista[];
  /** Cómo se ganan, según las reglas ACTIVAS del estudio. Vacío = no premia nada. */
  formasDeGanar: import('./gamificacion.ts').FormaDeGanar[];
  /** Lo que da asistir a una clase; `null` = el estudio no premia la asistencia. */
  creditosPorClase: number | null;
}

/** Plaza fija vigente de la alumna, ya con nombres (F2). */
export interface PlazaFijaVista {
  /** Ninguna cuota suya reserva ESTA clase: no se le promete que se reserve sola. */
  sinCuota?: boolean;
  /** Para pedir una pausa de esta plaza. `null` si el payload no lo trae. */
  id: string | null;
  diaSemana: number; hora: string; sala: string; tipo: string | null; estado: 'ACTIVA' | 'PAUSADA';
  /** Su sala (id): con el día y la hora, identifica su hueco en el horario. */
  salaId: string;
  /** La pausa que ha pedido y el estudio aún no ha contestado. */
  pausaPedida: { id: string; desde: string; hasta: string } | null;
  proximaFecha: string | null; vigenciaHasta: string | null;
  /** El horario publicado llega más allá y en su hueco no hay clase (ver lib/student/plaza-fija.ts). */
  sinClase: boolean;
  /** Pausa con fechas que aún no ha terminado; `enCurso` = hoy está dentro. */
  pausa: { desde: string; hasta: string; enCurso: boolean } | null;
  /** Sus próximas clases YA reservadas por esta clase fija (las que crea el motor), la más cercana primero. */
  proximas: ProximaClaseFijaVista[];
  /** Viene de una clase fija con nombre (varios días): se deja entera, no una franja suelta. */
  deClaseFija: boolean;
  /** Quién da la próxima clase de su hueco (`null` = sin clase próxima o sin saberlo). */
  instructora: string | null;
}
/**
 * Una próxima clase de su clase fija, con lo de SU sesión: la ventana de cancelación de su
 * tipo de clase (`null` = la del estudio) y lo que se le cobraría por cancelarla tarde
 * (`penalizacionTardiaQueSeCobraria`, `null` = nada). Por sesión y no por la plaza: una
 * plaza sin tipo (las importadas) se reserva en clases de tipos distintos.
 */
export type ProximaClaseFijaVista = import('./plaza-fija.ts').ProximaClaseFija & {
  ventanaCancelacionHoras: number | null;
  penalizacionTardiaEur: number | null;
  /** Hasta cuántas horas antes del inicio se cobraría (`horasDeCobroTardio`); `null` = nunca. */
  penalizacionTardiaHoras: number | null;
};
/**
 * ⚠️ NO se redeclara aquí: se reexporta la de `plaza-fija.ts`, que es donde vive
 * la proyección que la construye. Estaban las dos escritas a mano y a la
 * primera que ganó un campo (`detalle`, de dónde salió cada recuperación) el
 * tipo dejó de cuadrar con su propia función. Un tipo con dos definiciones es
 * dos tipos.
 */
export type RecuperacionesVista = import('./plaza-fija.ts').RecuperacionesVista;
/** Publicación del tablón del estudio (`posts_comunidad`), ya filtrada por audiencia en el servidor. */
export interface Post {
  id: string; texto: string; imagenUrl: string | null; autorNombre: string; autorInicial: string;
  /** Logo del estudio (Configuración → Tu marca), solo cuando el post lo firma el estudio
   *  (`autorNombre` coincide con el nombre del estudio) — no en el post de una instructora. */
  logoUrl: string | null;
  creadoEn: string; likes: number; tipo: 'TEXTO' | 'EVENTO';
  eventoFecha: string | null; eventoAforo: number | null; eventoLugar: string | null;
  /** Solo eventos: asistentes confirmadas. */
  totalAsistentes?: number;
  /** Solo eventos: si ESTA socia ya está apuntada. */
  apuntada: boolean;
  /** Si ESTA socia ya le ha dado a "me gusta". */
  likedByMe: boolean;
  comentariosCount: number;
  /** Fijada por el estudio: va arriba con la marca «Fijado». */
  fijado?: boolean;
}

/** Un comentario del hilo de un post (`comentarios_comunidad`). */
export interface ComentarioTablon {
  id: string; postId: string; autorNombre: string; autorInicial: string | null;
  texto: string; creadoEn: string; esMio: boolean;
  /** Retirado por el estudio: solo le llega a quien lo escribió. */
  oculto?: boolean;
  /** De una compañera (no del estudio): a quien lo escribió se la puede bloquear. */
  deAlumna?: boolean;
}

/** Máquina de estados de reserva (ver lib/booking-machine.ts). */
export type BookingState =
  | 'idle' | 'reviewing' | 'submitting'
  | 'confirmed' | 'waitlisted'
  | 'full' | 'conflict' | 'duplicate' | 'session-expired' | 'offline' | 'error';

/** Estados de datos para cualquier vista. */
export type ViewState = 'loading' | 'ready' | 'empty' | 'error' | 'offline';
