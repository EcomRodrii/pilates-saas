// Pausa de membresía: lo que comparten la ruta, la ficha y la app. Puro (se prueba con `node --test`).
//
// Las reglas de verdad viven en la base de datos (`crear_pausa_membresia` y compañía): aquí solo se lee lo que llega,
// se traducen sus errores y se escribe lo que se enseña.

export interface PausaMembresia {
  id: string;
  desde: string;
  /** Primer día fuera de la pausa. `null` = sin fecha: la termina una persona. */
  vuelveEl: string | null;
  cuotaMensual: number | null;
  cobroAutomatico: boolean;
  cobrarDesde: string | null;
  estado: 'PROGRAMADA' | 'ACTIVA' | 'FINALIZADA';
  finalizadaEl: string | null;
  creadaEn: string;
}

/** Lo que la app de la alumna sabe de su pausa. */
export interface PausaDeAlumna {
  desde: string;
  vuelveEl: string | null;
  cuotaMensual: number | null;
  estado: 'PROGRAMADA' | 'ACTIVA';
}

/** Cómo se lo cuenta su app, en segunda persona. */
export function textoPausaAlumna(p: PausaDeAlumna): { titulo: string; cuerpo: string } {
  const vuelta = p.vuelveEl ? `Vuelves el ${corta(p.vuelveEl)}.` : 'Tu estudio la termina cuando vuelvas.';
  const cuota = p.cuotaMensual ? ` Pagas ${euros(p.cuotaMensual)} al mes por conservar tu plaza.` : '';
  return p.estado === 'PROGRAMADA'
    ? { titulo: `Tu pausa empieza el ${corta(p.desde)}`, cuerpo: `Desde ese día no podrás reservar. ${vuelta}${cuota}` }
    : { titulo: 'Tu membresía está en pausa', cuerpo: `Mientras dura no puedes reservar clases. ${vuelta}${cuota} Si quieres volver antes, díselo a tu estudio.` };
}

export interface DatosPausa {
  desde: string;
  vuelveEl: string | null;
  cuotaMensual: number | null;
  cobroAutomatico: boolean;
}

export const CUOTA_MIN = 1;
export const CUOTA_MAX = 1000;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const esFecha = (v: unknown): v is string =>
  typeof v === 'string' && FECHA.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** Lee el cuerpo de la petición. Nada se da por bueno: un importe raro es un error, no un cero. */
export function leerDatosPausa(body: unknown): { ok: true; datos: DatosPausa } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!esFecha(b.desde)) return { ok: false, error: 'Elige desde qué día empieza la pausa.' };
  const vuelveEl = b.vuelveEl === null || b.vuelveEl === undefined || b.vuelveEl === '' ? null : b.vuelveEl;
  if (vuelveEl !== null && !esFecha(vuelveEl)) return { ok: false, error: 'La fecha de vuelta no es válida.' };
  let cuotaMensual: number | null = null;
  if (b.cuotaMensual !== null && b.cuotaMensual !== undefined) {
    const n = b.cuotaMensual;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < CUOTA_MIN || n > CUOTA_MAX || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
      return { ok: false, error: `La cuota tiene que ser un importe entre ${CUOTA_MIN} y ${CUOTA_MAX} €.` };
    }
    cuotaMensual = Math.round(n * 100) / 100;
  }
  return { ok: true, datos: { desde: b.desde, vuelveEl, cuotaMensual, cobroAutomatico: cuotaMensual !== null && b.cobroAutomatico === true } };
}

const MENSAJES: Record<string, { status: number; error: string }> = {
  SOCIA_NO_DISPONIBLE: { status: 409, error: 'No se puede pausar a un cliente dado de baja.' },
  CONGELACION_NO_PERMITIDA: { status: 409, error: 'Tu estudio tiene apagada la congelación de cuotas y bonos (Configuración → Cobros y facturas).' },
  FECHA_INICIO_NO_VALIDA: { status: 400, error: 'La pausa tiene que empezar hoy o más adelante, como mucho dentro de un año.' },
  FECHA_VUELTA_NO_VALIDA: { status: 400, error: 'La vuelta tiene que ser posterior al inicio de la pausa y a hoy.' },
  CUOTA_NO_VALIDA: { status: 400, error: `La cuota tiene que ser un importe entre ${CUOTA_MIN} y ${CUOTA_MAX} €.` },
  SIN_MEMBRESIA: { status: 409, error: 'No tiene ningún plan que pausar.' },
  YA_EN_PAUSA: { status: 409, error: 'Ya tiene una pausa abierta. Cámbiala o termínala.' },
  PAUSA_NO_ENCONTRADA: { status: 404, error: 'No se encuentra esa pausa.' },
  PAUSA_FINALIZADA: { status: 409, error: 'Esa pausa ya había terminado.' },
};

export function errorDePausa(mensajeCrudo: string | null | undefined): { status: number; error: string } | null {
  if (!mensajeCrudo) return null;
  if (mensajeCrudo.includes('uq_pausas_membresia_abierta')) return MENSAJES.YA_EN_PAUSA!;
  const codigo = Object.keys(MENSAJES).find(c => new RegExp(`(^|[^A-Z_])${c}($|[^A-Z_])`).test(mensajeCrudo));
  return codigo ? MENSAJES[codigo]! : null;
}

/** ¿Cae esta fecha (yyyy-mm-dd) dentro de la pausa? */
export function enPausaElDia(p: { desde: string; vuelveEl: string | null }, dia: string): boolean {
  return dia >= p.desde && (p.vuelveEl === null || dia < p.vuelveEl);
}

const corta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const euros = (n: number) => `${n.toLocaleString('es-ES', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2 })} €`;

/** Una línea que dice cuándo y cuánto. La usan la ficha y la app de la alumna. */
export function resumenPausa(p: { desde: string; vuelveEl: string | null; cuotaMensual: number | null; estado: string }): string {
  const cuando = p.estado === 'PROGRAMADA' ? `Empieza el ${corta(p.desde)}` : `Desde el ${corta(p.desde)}`;
  const vuelta = p.vuelveEl ? `vuelve el ${corta(p.vuelveEl)}` : 'sin fecha de vuelta';
  const cuota = p.cuotaMensual ? `${euros(p.cuotaMensual)} al mes de mantenimiento` : 'sin cobro';
  return `${cuando} · ${vuelta} · ${cuota}`;
}
