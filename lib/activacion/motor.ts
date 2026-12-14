// ───────────────────────────────────────────────────────────
// El motor de activación y adopción (14-dic-2026) — lógica pura, sin red ni Supabase.
//
// Un solo sitio decide, con datos reales y reglas deterministas (sin IA, sin servicios externos):
//   · en qué madurez está un estudio (`madurez`),
//   · si está atascado y dónde (`detectarBloqueo`): el servidor lo usa aunque nadie esté conectado,
//   · qué enseñarle ahora (`recomendar`): con prioridad, enfriamiento y condición de fin.
//
// Reglas que manda este fichero:
//   · Un dato que falta es `null` («no se sabe»), NUNCA 0 ni «no lo hace» (como lib/alta/embudo.ts).
//   · Completar la guía NO es estar activado: la activación es una reserva real; el uso, reservas
//     sostenidas. Mirar una pantalla no es un bloqueo ni un uso.
//   · Lo hecho es histórico; lo vigente es el estado de hoy: una tarea que deja de cumplirse se avisa,
//     no se borra de la historia (`regresiones`).
//   · Solo los estudios del alta nueva reciben acompañamiento (`senales.altaNueva`).
//
// Puro, sin `@/`: se prueba con `node --test`.
// ───────────────────────────────────────────────────────────

/** Igual que `masDias` de lib/utils.ts, aquí dentro para que el motor siga siendo puro y sin dependencias. */
function masDias(iso: string, dias: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** Horas sin actividad real con un bloqueo claro para empezar la recuperación (encargo del 14-dic). */
export const HORAS_HASTA_RECUPERAR = 24;
/** Reservas en 30 días para considerar el estudio operativo. */
export const RESERVAS_OPERATIVO = 10;
/** Días sin actividad que ponen en riesgo a un estudio ya activado. */
export const DIAS_RIESGO_ACTIVADO = 14;
/** Días sin actividad que ponen en riesgo a uno que aún no se activó. */
export const DIAS_RIESGO_SIN_ACTIVAR = 7;
/** Funcionalidades avanzadas en uso para llamarlo avanzado. */
export const AVANZADAS_PARA_AVANZADO = 3;

/** `null` = no se sabe. */
type Dato<T> = T | null;

export interface SenalesEstudio {
  /** Día de hoy en el estudio (`hoyEnEstudio()`, Madrid), AAAA-MM-DD. */
  hoy: string;
  /** Instante (ISO) en que se evalúa: para las horas sin actividad. */
  ahora: string;
  creadoEn: string;
  /** Nació del alta nueva: solo ellos reciben el acompañamiento. */
  altaNueva: boolean;
  // Bases y pasos con dato real
  datosBasicos: boolean;
  salas: boolean;
  instructoras: boolean;
  tipos: boolean;
  clasesProgramadas: boolean;
  tarifas: boolean;
  cobrosOnline: boolean;
  clientas: boolean;
  marcaPersonalizada: boolean;
  enlaceCompartido: Dato<boolean>;
  // Actividad real (acciones, no visitas)
  reservasTotal: Dato<number>;
  reservas30d: Dato<number>;
  /** Último instante (ISO) de una acción real de la propietaria o su equipo. */
  ultimaAccion: Dato<string>;
  /** Última pantalla visitada (solo para el mensaje; no define un bloqueo). */
  ultimaPantalla?: Dato<string>;
  /** Acciones empezadas y sin terminar (borradores). */
  accionesSinTerminar?: readonly string[];
  /** Funcionalidades avanzadas en uso (ids de `FUNCIONES`). */
  funcionesUsadas: readonly string[];
  /** Pasos de la guía saltados por la propietaria. */
  saltados?: readonly string[];
}

// ── Madurez ──────────────────────────────────────────────────────────────────

export const MADUREZ = ['registrado', 'en_configuracion', 'preparado', 'activado', 'operativo', 'avanzado'] as const;
export type Madurez = (typeof MADUREZ)[number];

export interface EstadoMadurez {
  madurez: Madurez;
  /** Riesgo de abandono: `null` si no se puede saber (sin dato de actividad). */
  riesgo: Dato<boolean>;
  /** Días sin acción real; `null` si no se sabe. */
  diasSinActividad: Dato<number>;
}

const diasEntre = (desde: string, hasta: string): number => Math.max(0, Math.floor((Date.parse(hasta) - Date.parse(desde)) / 86_400_000));

export function horasSinActividad(s: SenalesEstudio): Dato<number> {
  if (!s.ultimaAccion) return null;
  return Math.max(0, Math.floor((Date.parse(s.ahora) - Date.parse(s.ultimaAccion)) / 3_600_000));
}

export function madurez(s: SenalesEstudio): EstadoMadurez {
  const h = horasSinActividad(s);
  const dias = h === null ? null : Math.floor(h / 24);
  const listo = s.salas && s.instructoras && s.tipos && s.clasesProgramadas;
  const activado = (s.reservasTotal ?? 0) > 0;
  const operativo = activado && (s.reservas30d ?? 0) >= RESERVAS_OPERATIVO && dias !== null && dias <= DIAS_RIESGO_SIN_ACTIVAR;
  let m: Madurez;
  if (operativo && s.funcionesUsadas.length >= AVANZADAS_PARA_AVANZADO) m = 'avanzado';
  else if (operativo) m = 'operativo';
  else if (activado) m = 'activado';
  else if (listo) m = 'preparado';
  else if (s.salas || s.instructoras || s.tipos || s.clasesProgramadas || s.tarifas) m = 'en_configuracion';
  else m = 'registrado';
  const umbral = activado ? DIAS_RIESGO_ACTIVADO : DIAS_RIESGO_SIN_ACTIVAR;
  const riesgo = dias === null ? null : dias >= umbral && diasEntre(s.creadoEn, s.ahora) >= umbral;
  return { madurez: m, riesgo, diasSinActividad: dias };
}

// ── Bloqueos ─────────────────────────────────────────────────────────────────

export const TIPOS_BLOQUEO = ['sin_primera_clase', 'sin_bases', 'sin_tarifas', 'app_sin_publicar', 'sin_reservas'] as const;
export type TipoBloqueo = (typeof TIPOS_BLOQUEO)[number];

export interface Bloqueo {
  tipo: TipoBloqueo;
  /** La tarea pendiente y a dónde lleva. */
  tarea: string;
  href: string;
  horasSinActividad: number;
  /** Para el panel: por qué lo creemos. */
  motivo: string;
}

/**
 * ¿Está atascado? Solo con una tarea clave pendiente Y una acción real hace ≥ 24 h. Visitar una pantalla no es
 * un bloqueo. Sin dato de actividad (`null`) no se actúa: no se sabe. Un estudio que no es del alta nueva, o ya
 * operativo, nunca se señala. Devuelve el PRIMER bloqueo en el orden del camino (la dependencia manda).
 */
export function detectarBloqueo(s: SenalesEstudio, opciones: { sinInactividad?: boolean } = {}): Bloqueo | null {
  if (!s.altaNueva) return null;
  const h = horasSinActividad(s);
  // `sinInactividad`: ¿sigue pendiente la tarea? (para cerrar un caso: volver al panel no la resuelve).
  if (!opciones.sinInactividad && (h === null || h < HORAS_HASTA_RECUPERAR)) return null;
  if (h === null) return null;
  const { madurez: m } = madurez(s);
  if (m === 'operativo' || m === 'avanzado') return null;
  // El acompañamiento del arranque es para quien aún no recibió su primera reserva real: después, no es un bloqueo.
  if ((s.reservasTotal ?? 0) > 0) return null;
  const base = { horasSinActividad: h };
  const salt = new Set(s.saltados ?? []);
  if (!(s.salas && s.instructoras && s.tipos)) {
    return { ...base, tipo: 'sin_bases', tarea: 'Crear tu sala, tu instructora y tu tipo de clase', href: '/puesta-en-marcha', motivo: 'Faltan las bases para programar clases.' };
  }
  if (!s.clasesProgramadas) {
    return { ...base, tipo: 'sin_primera_clase', tarea: 'Programar tu primera clase', href: '/calendario?nueva=1', motivo: 'Tiene las bases pero ninguna clase en el calendario.' };
  }
  if (!s.tarifas && !salt.has('tarifas') && (s.reservasTotal ?? 0) === 0 && (s.accionesSinTerminar ?? []).includes('paquete')) {
    return { ...base, tipo: 'sin_tarifas', tarea: 'Terminar tu primer paquete', href: '/productos', motivo: 'Empezó un paquete y no lo terminó.' };
  }
  if (!s.marcaPersonalizada && s.enlaceCompartido === false) {
    return { ...base, tipo: 'app_sin_publicar', tarea: 'Compartir el enlace de tu app', href: '/puesta-en-marcha?paso=marca', motivo: 'Tiene clases, pero su app y su enlace no han salido de casa.' };
  }
  if ((s.reservasTotal ?? 0) === 0 && s.reservasTotal !== null) {
    return { ...base, tipo: 'sin_reservas', tarea: 'Conseguir tu primera reserva', href: '/puesta-en-marcha?paso=lanzamiento', motivo: 'Tiene clases programadas y ninguna reserva todavía.' };
  }
  return null;
}

/** Tareas que estaban cumplidas en la historia y hoy ya no lo están (se avisa; no se borra lo hecho). */
export function regresiones(historico: ReadonlySet<string>, hoy: Readonly<Record<string, boolean>>): string[] {
  return [...historico].filter(id => hoy[id] === false);
}

// ── Recomendaciones (descubrimiento de funciones) ────────────────────────────

export interface ContextoRecomendacion {
  /** El plan y los permisos permiten usarla: nunca se promociona lo que no se puede usar. */
  disponible: ReadonlySet<string>;
  /** Funciones aún no publicadas: nunca se promocionan. */
  noPublicadas?: ReadonlySet<string>;
  rol: 'PROPIETARIO' | 'MANAGER' | 'RECEPCION' | 'INSTRUCTOR';
}

/** Lo que el estudio hace, medido en sus datos (`null` = no se sabe). */
export interface UsoEstudio {
  clasesLlenasSinEspera: Dato<number>;
  cancelacionesTardias30d: Dato<number>;
  politicaCancelacionPuesta: Dato<boolean>;
  instructoras: number;
  sustitucionesAutomaticas: Dato<boolean>;
  cobrosManuales30d: Dato<number>;
  cobrosAutomaticosActivos: Dato<boolean>;
  clasesSinImagen: Dato<number>;
}

export interface Recomendacion {
  id: string;
  titulo: string;
  beneficio: string;
  accion: { label: string; href: string };
  /** Menor = antes. */
  prioridad: number;
  /** Días de silencio tras descartarla o dejarla pasar. */
  enfriamientoDias: number;
  /** Función de `disponible` que exige. */
  requiere: string;
  /** Roles que la ven. */
  roles: readonly ContextoRecomendacion['rol'][];
  /** ¿Se cumple lo que la dispara? Con `null` NO se dispara. */
  aplica: (s: SenalesEstudio, u: UsoEstudio) => boolean;
  /** ¿Ya hecho? Entonces desaparece para siempre. */
  hecha: (s: SenalesEstudio, u: UsoEstudio) => boolean;
}

const GESTION = ['PROPIETARIO', 'MANAGER'] as const;

export const RECOMENDACIONES: readonly Recomendacion[] = [
  {
    id: 'lista-espera', titulo: 'Activa la lista de espera', prioridad: 10, enfriamientoDias: 14, requiere: 'lista_espera', roles: GESTION,
    beneficio: 'Si una clase se llena, tus clientas se apuntan a la espera y la plaza que se libere no se pierde.',
    accion: { label: 'Ver la lista de espera', href: '/configuracion?tab=reservas' },
    aplica: (_s, u) => (u.clasesLlenasSinEspera ?? 0) >= 2,
    hecha: (s) => s.funcionesUsadas.includes('lista_espera'),
  },
  {
    id: 'politica-cancelacion', titulo: 'Pon una política de cancelación', prioridad: 20, enfriamientoDias: 14, requiere: 'politica_cancelacion', roles: GESTION,
    beneficio: 'Cancelar tarde te cuesta una plaza vacía. Una regla clara evita las discusiones y recupera plazas.',
    accion: { label: 'Decidir mis reglas', href: '/configuracion?tab=reservas' },
    aplica: (_s, u) => (u.cancelacionesTardias30d ?? 0) >= 3 && u.politicaCancelacionPuesta === false,
    hecha: (_s, u) => u.politicaCancelacionPuesta === true,
  },
  {
    id: 'sustituciones', titulo: 'Automatiza las sustituciones', prioridad: 30, enfriamientoDias: 21, requiere: 'sustituciones', roles: GESTION,
    beneficio: 'Si una instructora falta, Tentare avisa a las demás por ti y la clase no se cae.',
    accion: { label: 'Configurar sustituciones', href: '/equipo' },
    aplica: (_s, u) => u.instructoras >= 2 && u.sustitucionesAutomaticas === false,
    hecha: (_s, u) => u.sustitucionesAutomaticas === true,
  },
  {
    id: 'cobros-automaticos', titulo: 'Cobra sin ir clase a clase', prioridad: 25, enfriamientoDias: 21, requiere: 'cobros_online', roles: ['PROPIETARIO'],
    beneficio: 'Con Stripe y cuotas, el cobro se hace solo cada mes y no tienes que apuntarlo a mano.',
    accion: { label: 'Conectar Stripe', href: '/configuracion?tab=conexiones#integracion-stripe' },
    aplica: (_s, u) => (u.cobrosManuales30d ?? 0) >= 5 && u.cobrosAutomaticosActivos === false,
    hecha: (s, u) => s.cobrosOnline && u.cobrosAutomaticosActivos === true,
  },
  {
    id: 'app-sin-personalizar', titulo: 'Haz tuya la app de tus clientas', prioridad: 40, enfriamientoDias: 14, requiere: 'marca', roles: GESTION,
    beneficio: 'Con tu logo y tu color, tus clientas reconocen tu estudio al reservar.',
    accion: { label: 'Personalizar mi app', href: '/configuracion?tab=marca' },
    aplica: (s) => !s.marcaPersonalizada && (s.reservasTotal ?? 0) > 0,
    hecha: (s) => s.marcaPersonalizada,
  },
  {
    id: 'compartir-enlace', titulo: 'Comparte tu enlace de reservas', prioridad: 15, enfriamientoDias: 7, requiere: 'enlace', roles: GESTION,
    beneficio: 'Tus clientas reservan desde el móvil sin llamarte. Un mensaje de WhatsApp basta.',
    accion: { label: 'Compartir mi enlace', href: '/puesta-en-marcha?paso=lanzamiento' },
    aplica: (s) => s.clasesProgramadas && s.enlaceCompartido === false,
    hecha: (s) => s.enlaceCompartido === true,
  },
  {
    id: 'imagenes-clases', titulo: 'Pon una foto a tus clases', prioridad: 50, enfriamientoDias: 30, requiere: 'imagenes_clase', roles: GESTION,
    beneficio: 'Una foto hace que la clase se vea en la app y ayuda a que la elijan.',
    accion: { label: 'Añadir fotos', href: '/configuracion?tab=clases' },
    aplica: (_s, u) => (u.clasesSinImagen ?? 0) >= 1,
    hecha: (_s, u) => u.clasesSinImagen === 0,
  },
];

/** Lo que recuerda el estudio de cada recomendación. */
export interface MemoriaRecomendacion {
  id: string;
  /** Día en que se descartó o se pospuso (AAAA-MM-DD). */
  descartadaEn?: string;
  /** Aplazada hasta este día (inclusive). */
  hasta?: string;
  hechaEn?: string;
}

export function recomendar(
  s: SenalesEstudio, u: UsoEstudio, ctx: ContextoRecomendacion, memoria: readonly MemoriaRecomendacion[], limite = 1,
): Recomendacion[] {
  const mem = new Map(memoria.map(m => [m.id, m]));
  return RECOMENDACIONES
    .filter(r => {
      if (!r.roles.includes(ctx.rol)) return false;
      if (!ctx.disponible.has(r.requiere) || ctx.noPublicadas?.has(r.requiere)) return false;
      const m = mem.get(r.id);
      if (m?.hechaEn || r.hecha(s, u)) return false;
      if (m?.hasta && s.hoy <= m.hasta) return false;
      if (m?.descartadaEn && s.hoy < masDias(m.descartadaEn, r.enfriamientoDias)) return false;
      return r.aplica(s, u);
    })
    .sort((a, b) => a.prioridad - b.prioridad)
    .slice(0, Math.max(0, limite));
}

/** Lo aprendido por una persona (`activacion_aprendizaje`) → la memoria que usa `recomendar`. */
export function memoriaDeAprendido(
  filas: readonly { clave: string; estado: string; hasta: string | null; actualizadoEn?: string }[],
): MemoriaRecomendacion[] {
  return filas.flatMap((f): MemoriaRecomendacion[] => {
    const dia = f.actualizadoEn?.slice(0, 10);
    if (f.estado === 'descartada') return [{ id: f.clave, descartadaEn: dia }];
    if (f.estado === 'aplazada' && f.hasta) return [{ id: f.clave, hasta: f.hasta }];
    if (f.estado === 'hecha') return [{ id: f.clave, hechaEn: dia ?? f.hasta ?? '1970-01-01' }];
    return [];
  });
}
