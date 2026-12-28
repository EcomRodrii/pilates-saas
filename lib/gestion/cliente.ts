'use client';

// Tentare Manager: las llamadas al servidor desde la app. Una sola puerta para las pantallas, que no
// saben a qué ruta va cada rol:
//
// - El EQUIPO (propietaria, gerencia, recepción) va por `/api/gestion/*`.
// - La INSTRUCTORA va por sus rutas de siempre (`/api/portal/instructora/*`, con el `slug` de su sede),
//   que ya la limitan a sus clases, a «Asistió» y a su ventana de la lista, y apuntan su clase como dada.
//   Manager no repite nada de eso: solo cambia con qué sesión se llama (la del panel).
//
// ⚠️ La sesión es la del cliente del panel (`lib/db/supabase`). Nada de `lib/api-client` aquí: carga el
// cliente del portal, y dos clientes de auth leyendo la misma URL ya dieron un fallo de acceso
// intermitente (ver `lib/auth/rutas-retorno-auth-staff.ts`).

import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/db/supabase';
import { mensajeSeguro } from '@/lib/errores';
import type { Capacidades, RolGestion, AccionLista } from '@/lib/gestion/actor-reglas';
import type { RespuestaAcceso, TransporteEscaneo } from '@/lib/acceso/escaneo-reglas';
import type { RespuestaDecision, RespuestaEscaneo } from '@/lib/acceso/escanear-servidor';
import type { Alta } from '@/lib/gestion/alta-en-panel';
import type { ClaseGestion } from '@/lib/gestion/agenda-servidor';
import type { ClaseQueDa, EstadoEnLista, ListaDeClase } from '@/lib/student/agenda-instructora';
import type { ResultadoToque } from '@/lib/asistencia/use-lista-en-vivo';
import type { EstadoFila } from '@/lib/asistencia/lista-clase';
import type { EstadoContratada } from '@/lib/membresias/contratadas';
import { vaciarCache } from '@/lib/gestion/cache-lectura';
import { pedirSinExpulsar, sesionViva } from '@/lib/gestion/respuesta-401';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';
import { leerGuardada, noContesta } from '@/lib/gestion/sesion-guardada';

export type { ClaseGestion };

export interface SesionGestion {
  userId: string;
  rol: RolGestion;
  studioId: string;
  slug: string;
  estudio: string;
  nombre: string;
  capacidades: Capacidades;
  /** El estudio usa el control de acceso con QR: se ofrece «Escanear». */
  qrAcceso: boolean;
  /** Puede poner una clase en la agenda: el equipo, o el instructor si su estudio le deja. */
  creaClases: boolean;
  /** Lo que a un estudio recién creado le falta por hacer en el panel. */
  alta?: Alta;
}

/** Por qué no se pudo leer: decide qué se enseña (entrar otra vez, sin conexión o «vuelve a intentarlo»). */
export class ErrorGestion extends Error {
  constructor(readonly tipo: 'sin-sesion' | 'sin-red' | 'servidor', mensaje?: string) {
    super(mensaje ?? tipo);
  }
}

const SESION_CADUCADA = 'Tu sesión ha caducado. Vuelve a entrar.';
const SIN_RED_AL_MARCAR = 'Sin conexión: no se ha guardado.';

/** La sesión de este dispositivo; `null`, si de verdad no hay. Si ahora no se puede saber, es como no tener red. */
export async function leerSesionGuardada(): Promise<Session | null> {
  const leida = await leerGuardada(supabase.auth);
  if (leida === 'no-se-sabe') throw new ErrorGestion('sin-red');
  return leida;
}

/** El servidor acaba de contestar que el estudio está cerrado: `use-bloqueo.ts` lo comprueba ya, sin esperar a su hora. */
export const AVISO_CERRADO = 'tentare-manager:cerrado';

async function pedir(ruta: string, init: RequestInit = {}): Promise<Response> {
  const t = (await leerSesionGuardada())?.access_token;
  if (!t) throw new ErrorGestion('sin-sesion');
  try {
    const res = await fetch(ruta, {
      ...init,
      cache: 'no-store',
      // Un fichero (FormData) pone su propio tipo: solo el texto se anuncia como JSON.
      headers: { ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${t}`, ...init.headers },
    });
    if (res.status === 402) window.dispatchEvent(new Event(AVISO_CERRADO));
    return res;
  } catch {
    throw new ErrorGestion('sin-red');
  }
}

/** Quién es, según auth. ⚠️ Saturado o caído no es «nadie»: el login vería la sesión viva y devolvería aquí, una y otra vez. */
async function quienDiceAuth(): Promise<'alguien' | 'nadie' | 'no-contesta'> {
  try {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (user) return 'alguien';
    return noContesta(error) ? 'no-contesta' : 'nadie';
  } catch {
    return 'no-contesta';
  }
}

/** Varias pantallas pueden recibir el 401 a la vez: se pregunta una sola vez por todas. */
let preguntando: Promise<boolean> | null = null;
function sigueDentro(): Promise<boolean> {
  preguntando ??= leerSesionGestion().then((r) => sesionViva(r.tipo)).finally(() => { preguntando = null; });
  return preguntando;
}

/** La puerta de todas las pantallas. Un 401 que llegue de aquí es ya una sesión que no vale (ver `respuesta-401.ts`). */
export const llamar = (ruta: string, init: RequestInit = {}): Promise<Response> =>
  pedirSinExpulsar(() => pedir(ruta, init), sigueDentro, async () => (await quienDiceAuth()) === 'nadie');

/** Con una red que no contesta, más es quedarse sin decir nada. */
const ESPERA_MS = 15_000;

/** Una petición y la lectura de su respuesta, con ese límite: pasado, es como no tener red. */
async function conLimite<T>(ruta: string, init: RequestInit = {}, como = llamar): Promise<{ res: Response; d: T | null }> {
  const abortar = new AbortController();
  const corte = setTimeout(() => abortar.abort(), ESPERA_MS);
  try {
    const res = await como(ruta, { ...init, signal: abortar.signal });
    return { res, d: await res.json().catch(() => null) as T | null };
  } finally {
    clearTimeout(corte);
  }
}

/** Para LEER. Lo que guarda algo va por `guardar`. */
export const post = (ruta: string, cuerpo: unknown) => llamar(ruta, { method: 'POST', body: JSON.stringify(cuerpo) });

// Al abrir se enseña la última sesión guardada mientras el servidor la confirma (`ShellManager`). Leer no espera a eso;
// guardar, sí: la sede o el papel pueden haber cambiado en otro sitio, y se escribiría donde no se está viendo.
let duda: { firme: Promise<boolean>; resolver: (esLaQueSeVe: boolean) => void } | null = null;
export const sesionEnDuda = () => duda !== null;
export function dudarDeLaSesion(): void {
  if (duda) return;
  let resolver: (esLaQueSeVe: boolean) => void = () => {};
  const firme = new Promise<boolean>((ok) => { resolver = ok; });
  duda = { firme, resolver };
}
export function resolverDuda(esLaQueSeVe: boolean): void {
  duda?.resolver(esLaQueSeVe);
  duda = null;
}
const SIN_COMPROBAR = 'No se ha guardado: aún no hemos podido comprobar tu sesión. Vuelve a intentarlo.';
const sesionFirme = (): Promise<boolean> | boolean =>
  // Sin red no hay nada que esperar: al mandarlo ya se dice que no la hay.
  (duda && navigator.onLine ? Promise.race([duda.firme, new Promise<boolean>((ok) => setTimeout(() => ok(false), ESPERA_MS))]) : true);

/**
 * `llamar`, para lo que guarda algo. Si la sesión no se confirma, o es otra, no se manda y se contesta como un «no» del
 * servidor. ⚠️ Con un código que ninguna ruta usa: un 409, al aprobar una reserva, se lee como «ya no está pendiente».
 */
export async function llamarAlGuardar(ruta: string, init: RequestInit): Promise<Response> {
  if (await sesionFirme()) return llamar(ruta, init);
  return new Response(JSON.stringify({ error: SIN_COMPROBAR }), { status: 412, headers: { 'Content-Type': 'application/json' } });
}
export const guardar = (ruta: string, cuerpo: unknown) => llamarAlGuardar(ruta, { method: 'POST', body: JSON.stringify(cuerpo) });
/** Lo mismo, para lo que se guarda directamente en la base. */
export async function guardarEnLaBase(hacer: () => Promise<{ ok: true } | { ok: false; error: unknown }>): Promise<{ ok: true } | { ok: false; error: unknown }> {
  try {
    return await sesionFirme() ? await hacer() : { ok: false, error: new Error(SIN_COMPROBAR) };
  } catch (error) {
    return { ok: false, error };
  }
}

/** Lo leído es de otra sede: Manager arranca de nuevo, sin la copia (con ella volvería a abrir la misma, una y otra vez). */
export function arrancarEnOtraSede(): Promise<never> {
  try { vaciarCache(window.localStorage); } catch { /* sin almacén no hay copia */ }
  window.location.assign(INICIO_MANAGER);
  return new Promise<never>(() => {});
}

export type EstadoSesionGestion =
  | { tipo: 'ok'; sesion: SesionGestion }
  | { tipo: 'sin-sesion' }
  /** Sesión válida, pero de nadie del equipo de esta sede (una alumna, una cuenta de Network). */
  | { tipo: 'sin-acceso' }
  | { tipo: 'doble-factor' }
  | { tipo: 'sin-red' }
  | { tipo: 'error' };

/** Quién ha entrado, en qué sede y qué puede hacer. Lo primero que lee la app. */
export async function leerSesionGestion(): Promise<EstadoSesionGestion> {
  let session: Session | null;
  let res: Response;
  type Cuerpo = Partial<Omit<SesionGestion, 'userId'>> & { error?: string };
  let d: Cuerpo | null;
  try {
    session = await leerSesionGuardada();
    if (!session) return { tipo: 'sin-sesion' };
    ({ res, d } = await conLimite<Cuerpo>('/api/gestion/sesion', {}, pedir));
  } catch (e) {
    return { tipo: e instanceof ErrorGestion && e.tipo === 'sin-sesion' ? 'sin-sesion' : 'sin-red' };
  }
  if (res.status === 401) {
    // El servidor dice lo mismo a un token caducado que a una cuenta sin equipo. Mandar al login a la
    // segunda sería un bucle (el login ve la sesión y la devuelve aquí): se pregunta a auth quién es.
    const quien = await quienDiceAuth();
    return { tipo: quien === 'alguien' ? 'sin-acceso' : quien === 'nadie' ? 'sin-sesion' : 'sin-red' };
  }
  if (res.status === 403 && d?.error === 'doble_factor_requerido') return { tipo: 'doble-factor' };
  if (!res.ok || !d?.rol || !d.studioId || !d.capacidades) return { tipo: 'error' };
  return {
    tipo: 'ok',
    sesion: {
      userId: session.user.id,
      rol: d.rol,
      studioId: d.studioId,
      slug: d.slug ?? '',
      estudio: d.estudio ?? '',
      nombre: d.nombre ?? '',
      capacidades: d.capacidades,
      qrAcceso: d.qrAcceso === true,
      creaClases: d.creaClases === true,
      alta: d.alta ?? null,
    },
  };
}

export function comprobar(res: Response, que: string): void {
  if (res.status === 401) throw new ErrorGestion('sin-sesion');
  if (!res.ok) throw new ErrorGestion('servidor', `${que} ${res.status}`);
}

/** Las clases entre dos días (YYYY-MM-DD, ambos incluidos), con recuentos y sin datos de clientas. */
export async function leerAgenda(
  s: SesionGestion, desde: string, hasta: string,
  /** El instructor elige: sus clases o el calendario general del estudio (solo lectura). */
  ambito: 'suyas' | 'estudio' = 'suyas',
): Promise<ClaseGestion[]> {
  if (s.capacidades.equipo || ambito === 'estudio') {
    const res = await post('/api/gestion/agenda', { desde, hasta });
    comprobar(res, 'gestion/agenda');
    const d = await res.json().catch(() => null) as { clases?: ClaseGestion[] } | null;
    return Array.isArray(d?.clases) ? d.clases : [];
  }
  const res = await post('/api/portal/instructora/agenda', { slug: s.slug, desde, hasta });
  comprobar(res, 'instructora/agenda');
  const d = await res.json().catch(() => null) as { clases?: ClaseQueDa[] } | null;
  // Las suyas: no hace falta decirle quién la da.
  return (Array.isArray(d?.clases) ? d.clases : []).map(({ baja: _baja, ...c }) => ({ ...c, instructora: null }));
}

/** La lista de una clase. `null` si no existe o no es de quien mira (otra sede, otra instructora). */
export async function leerLista(s: SesionGestion, sesionId: string): Promise<ListaDeClase | null> {
  const res = s.capacidades.equipo
    ? await post('/api/gestion/lista', { sesionId, accion: 'leer' })
    : await post('/api/portal/instructora/lista', { slug: s.slug, sesionId, accion: 'leer' });
  if (res.status === 404) return null;
  comprobar(res, 'lista');
  const d = await res.json().catch(() => null) as Partial<ListaDeClase> | null;
  if (!d?.clase) return null;
  return {
    clase: d.clase, alumnas: Array.isArray(d.alumnas) ? d.alumnas : [],
    ...(s.capacidades.equipo ? { instructora: d.instructora, espera: d.espera ?? [], porAprobar: d.porAprobar ?? [], hueco: d.hueco === true } : {}),
  };
}

const ESTADOS: readonly EstadoEnLista[] = ['por-marcar', 'asistio', 'no-vino'];

/** Marca en la lista. Lo que se pinta después es lo que devuelve el servidor, nunca lo que se pidió. */
export async function marcarEnLista(
  s: SesionGestion, sesionId: string, reservaId: string, accion: AccionLista,
): Promise<ResultadoToque> {
  // La instructora solo marca o quita «Asistió» (su ruta lo vuelve a comprobar).
  if (!s.capacidades.equipo && accion !== 'asistio' && accion !== 'deshacer') {
    return { ok: false, error: 'Eso lo corrige el estudio.' };
  }
  let res: Response;
  try {
    res = s.capacidades.equipo
      ? await guardar('/api/gestion/lista', { sesionId, reservaId, accion })
      : await guardar('/api/portal/instructora/lista', { slug: s.slug, sesionId, reservaId, accion });
  } catch (e) {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
    return { ok: false, error: SIN_RED_AL_MARCAR };
  }
  if (res.status === 401) return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
  const d = await res.json().catch(() => ({})) as { ok?: boolean; estado?: string; error?: string; aviso?: unknown };
  if (!res.ok || !d.ok || !ESTADOS.includes(d.estado as EstadoEnLista)) {
    return { ok: false, error: d.error || 'No se ha guardado. Vuelve a intentarlo.' };
  }
  return { ok: true, estado: d.estado as EstadoEnLista, ...(typeof d.aviso === 'string' && d.aviso ? { aviso: d.aviso } : {}) };
}

/** Una petición del escáner: la sesión caducada y la falta de red (o que no conteste) se distinguen de un «no» del servidor. */
async function pedirAcceso<T>(
  ruta: string, cuerpo: unknown, respaldo: string, sinRed: string, valida: (d: T) => boolean = () => true,
): Promise<RespuestaAcceso<T>> {
  let res: Response;
  let d: (T & { error?: unknown }) | null;
  try {
    ({ res, d } = await conLimite<T & { error?: unknown }>(ruta, { method: 'POST', body: JSON.stringify(cuerpo) }));
  } catch (e) {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
    return { ok: false, error: sinRed };
  }
  if (res.status === 401) return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
  if (!res.ok || !d || !valida(d)) return { ok: false, error: mensajeSeguro(d?.error, respaldo) };
  return { ok: true, datos: d };
}

const NO_SE_PUDO_LEER = 'No hemos podido comprobar el QR. Vuelve a intentarlo.';
const SIN_RED_AL_LEER = 'Sin conexión: no hemos podido comprobar el QR.';

/**
 * El escáner de Manager. Las rutas son las de siempre y cada una vuelve a comprobar quién llama:
 * - Equipo: las del mostrador del panel (`/api/acceso/*`). Contra una clase o contra todas las de ahora;
 *   aprueba pendientes, abre la puerta y quita la asistencia desde su lista (`/api/gestion/lista`).
 * - Instructora: la de su lista (`/api/portal/instructora/escanear`), siempre contra su clase. Sin aprobar,
 *   sin puerta, sin foto ni datos de dinero; «Deshacer» es su mismo «Quitar asistencia» de la lista.
 */
export function transporteEscaneo(s: SesionGestion, sesionId: string | null): TransporteEscaneo {
  const deshacer = async (r: RespuestaEscaneo): Promise<RespuestaAcceso<unknown>> => {
    if (!r.clase || !r.reservaId) return { ok: false, error: 'Quítala desde la lista de la clase.' };
    const t = await marcarEnLista(s, r.clase.id, r.reservaId, 'deshacer');
    return t.ok ? { ok: true, datos: t.estado } : t;
  };
  const marcar = async (r: RespuestaEscaneo): Promise<RespuestaAcceso<unknown>> => {
    if (!r.clase || !r.reservaId) return { ok: false, error: 'Márcala desde la lista de la clase.' };
    const t = await marcarEnLista(s, r.clase.id, r.reservaId, 'asistio');
    return t.ok ? { ok: true, datos: t.estado } : t;
  };
  if (s.capacidades.equipo) {
    return {
      escanear: (lectura, clase) => pedirAcceso<RespuestaEscaneo>(
        '/api/acceso/escanear', { lectura, sesionId: clase }, NO_SE_PUDO_LEER, SIN_RED_AL_LEER,
      ),
      decidir: (escaneoId, decision) => pedirAcceso<RespuestaDecision>(
        '/api/acceso/decidir', { escaneoId, decision }, 'No se ha guardado. Vuelve a intentarlo.', SIN_RED_AL_MARCAR,
      ),
      abrirPuerta: (escaneoId) => pedirAcceso<{ puerta: 'abierta' | 'fallo' }>(
        '/api/acceso/puerta', { escaneoId }, 'No se ha podido abrir la puerta. Ábrela a mano.', 'Sin conexión: ábrela a mano.',
        (d) => d.puerta === 'abierta' || d.puerta === 'fallo',
      ),
      deshacer,
      marcar,
    };
  }
  const sinClase = { ok: false as const, error: 'Abre la clase para escanear.' };
  return {
    escanear: async (lectura) => (sesionId
      ? pedirAcceso<RespuestaEscaneo>(
        '/api/portal/instructora/escanear', { slug: s.slug, sesionId, accion: 'escanear', lectura }, NO_SE_PUDO_LEER, SIN_RED_AL_LEER,
      )
      : sinClase),
    decidir: async (escaneoId, decision) => {
      if (decision === 'APROBAR') return { ok: false, error: 'Aprobarla es cosa del estudio.' };
      if (!sesionId) return sinClase;
      return pedirAcceso<RespuestaDecision>(
        '/api/portal/instructora/escanear', { slug: s.slug, sesionId, accion: 'decidir', escaneoId, decision },
        'No se ha guardado. Vuelve a intentarlo.', SIN_RED_AL_MARCAR,
      );
    },
    deshacer,
    marcar,
  };
}

export interface SedeGestion { id: string; nombre: string; rol: string | null }

/** Las sedes que puede llevar (la misma consulta que el selector del panel). */
export async function leerSedes(): Promise<SedeGestion[]> {
  try {
    const { data, error } = await supabase.rpc('mis_estudios');
    if (error) return [];
    return ((data ?? []) as Array<{ id: string; nombre: string; rol: string | null }>)
      .map(({ id, nombre, rol }) => ({ id, nombre, rol }));
  } catch {
    return [];
  }
}

/** Guarda la sede activa (la misma fila que el panel: `sesion_activa`). */
export async function guardarSedeActiva(userId: string, studioId: string): Promise<boolean> {
  const { error } = await supabase.from('sesion_activa').upsert({ auth_user_id: userId, studio_id: studioId });
  return !error;
}

// ── Clases: crear una puntual (el equipo, la de cualquiera; el instructor, la suya si el estudio le deja) y mover
// hora o sala (solo el equipo). La ruta de cada uno lo vuelve a comprobar ──────────

export interface OpcionesClase {
  tipos: { id: string; nombre: string; duracionMin: number }[];
  salas: { id: string; nombre: string }[];
  /** Vacío para el instructor: su clase va siempre a su nombre. */
  instructoras: { id: string; nombre: string }[];
}

/** `no-puede`: el estudio ya no deja al instructor crear sus clases (al abrir la app sí). */
export async function leerOpcionesClase(s: SesionGestion, sesionId?: string): Promise<OpcionesClase | 'no-puede' | null> {
  const { equipo } = s.capacidades;
  try {
    const res = await (equipo
      ? post('/api/gestion/clase', { accion: 'opciones', sesionId })
      : post('/api/portal/instructora/clases', { slug: s.slug, accion: 'opciones' }));
    if (!res.ok) return null;
    const d = await res.json().catch(() => null) as Partial<OpcionesClase> & { puedeCrear?: boolean } | null;
    if (!equipo && d?.puedeCrear === false) return 'no-puede';
    if (!d || !Array.isArray(d.tipos) || !Array.isArray(d.salas)) return null;
    if (!equipo) return { tipos: d.tipos, salas: d.salas, instructoras: [] };
    return Array.isArray(d.instructoras) ? { tipos: d.tipos, salas: d.salas, instructoras: d.instructoras } : null;
  } catch {
    return null;
  }
}

export type ResultadoClase =
  | { ok: true; sesionId: string; porCorreo: number; enApp: number; sinCorreo: number; avisoFallido: boolean; sinCambios: boolean }
  | { ok: false; error: string; sesionCaducada?: boolean };

async function escribirClase(cuerpo: Record<string, unknown>, ruta = '/api/gestion/clase'): Promise<ResultadoClase> {
  let res: Response;
  try {
    res = await guardar(ruta, cuerpo);
  } catch (e) {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
    return { ok: false, error: SIN_RED_AL_MARCAR };
  }
  if (res.status === 401) return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
  const d = await res.json().catch(() => ({})) as { ok?: boolean; sesionId?: string; porCorreo?: number; enApp?: number; sinCorreo?: number; avisoFallido?: boolean; sinCambios?: boolean; error?: unknown };
  // Lo que se dice es lo que devuelve el servidor, nunca lo que se pidió.
  if (!res.ok || !d.ok) return { ok: false, error: mensajeSeguro(d.error, 'No se ha guardado. Vuelve a intentarlo.') };
  return { ok: true, sesionId: d.sesionId ?? '', porCorreo: d.porCorreo ?? 0, enApp: d.enApp ?? 0, sinCorreo: d.sinCorreo ?? 0, avisoFallido: d.avisoFallido === true, sinCambios: d.sinCambios === true };
}

/** `instructorId`, solo el equipo: al instructor lo pone el servidor desde su sesión. */
export const crearClasePuntualGestion = (
  s: SesionGestion, { instructorId, ...c }: { tipoClaseId: string; salaId: string; instructorId: string; fecha: string; hora: string },
) => (s.capacidades.equipo
  ? escribirClase({ accion: 'crear', instructorId, ...c })
  : escribirClase({ slug: s.slug, accion: 'crear', ...c }, '/api/portal/instructora/clases'));

export const moverClaseGestionCliente = (c: { sesionId: string; fecha?: string; hora?: string; salaId?: string; duracionMin?: number; soloEsta?: true }) =>
  escribirClase({ accion: 'mover', ...c });

export const cambiarTipoClaseGestionCliente = (c: { sesionId: string; tipoClaseId: string }) =>
  escribirClase({ accion: 'tipo', ...c });

export type ResultadoAforo =
  | { ok: true; aforo: number; anterior: number; ocupadas: number; enEspera: number; sinCambios: boolean }
  | { ok: false; error: string; sesionCaducada?: boolean; requiereConfirmacion?: { ocupadas: number; aforo: number; capacidadSala: number | null } };

/** Plazas de UNA clase (solo el equipo). La serie no se toca. */
export async function cambiarAforoClaseGestionCliente(c: { sesionId: string; aforo: number; aceptadas?: number }): Promise<ResultadoAforo> {
  let res: Response;
  try {
    res = await guardar('/api/gestion/clase', { accion: 'aforo', ...c });
  } catch (e) {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
    return { ok: false, error: SIN_RED_AL_MARCAR };
  }
  if (res.status === 401) return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
  const d = await res.json().catch(() => ({})) as Partial<Extract<ResultadoAforo, { ok: true }>> & {
    error?: unknown; requiereConfirmacion?: { ocupadas: number; aforo: number; capacidadSala: number | null };
  };
  if (!res.ok || !d.ok) {
    return {
      ok: false, error: mensajeSeguro(d.error, 'No se ha guardado. Vuelve a intentarlo.'),
      ...(d.requiereConfirmacion ? { requiereConfirmacion: d.requiereConfirmacion } : {}),
    };
  }
  return { ok: true, aforo: d.aforo ?? c.aforo, anterior: d.anterior ?? c.aforo, ocupadas: d.ocupadas ?? 0, enEspera: d.enEspera ?? 0, sinCambios: d.sinCambios === true };
}

export type ResultadoCancelar =
  | {
    ok: true; sesionId: string; reservasCanceladas: number; porCorreo: number; sinCorreo: number; correoFallido: number; bonosSinDevolver: number;
    asistenciasCorregidas: number; noVinoCorregidas: number; penalizacionesAnuladas: number; penalizacionesARevisar: number;
    cobrosPorRevisar: boolean; asistenciasSinCorregir: number; plataformaConVisita: number;
  }
  | {
    ok: false; error: string; sesionCaducada?: boolean; claseCancelada?: boolean;
    /** La clase tiene asistencias registradas: no se ha tocado nada hasta que se confirme. */
    requiereConfirmacion?: { asistidas: number; noVino: number; penalizacionesConRecibo?: number; cobroEnCurso?: number };
  };

/** Cancela UNA clase (solo el equipo). Lo que se enseña después es lo que el servidor contesta, no lo pedido. */
export async function cancelarClaseGestionCliente(c: { sesionId: string; confirmarCorreccion?: boolean }): Promise<ResultadoCancelar> {
  let res: Response;
  try {
    res = await guardar('/api/gestion/clase', { accion: 'cancelar', ...c });
  } catch (e) {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
    return { ok: false, error: SIN_RED_AL_MARCAR };
  }
  if (res.status === 401) return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
  const d = await res.json().catch(() => ({})) as {
    ok?: boolean; sesionId?: string; reservasCanceladas?: number; porCorreo?: number; sinCorreo?: number; correoFallido?: number;
    bonosSinDevolver?: number; claseCancelada?: boolean; error?: unknown;
    asistenciasCorregidas?: number; noVinoCorregidas?: number; penalizacionesAnuladas?: number; penalizacionesARevisar?: number;
    cobrosPorRevisar?: boolean; asistenciasSinCorregir?: number; plataformaConVisita?: number;
    requiereConfirmacion?: { asistidas?: number; noVino?: number; penalizacionesConRecibo?: number; cobroEnCurso?: number };
  };
  if (!res.ok || !d.ok) {
    const rc = d.requiereConfirmacion;
    return {
      ok: false, error: mensajeSeguro(d.error, 'No se ha cancelado. Vuelve a intentarlo.'),
      ...(d.claseCancelada ? { claseCancelada: true } : {}),
      ...(rc ? { requiereConfirmacion: {
        asistidas: rc.asistidas ?? 0, noVino: rc.noVino ?? 0,
        ...(rc.penalizacionesConRecibo ? { penalizacionesConRecibo: rc.penalizacionesConRecibo } : {}),
        ...(rc.cobroEnCurso ? { cobroEnCurso: rc.cobroEnCurso } : {}),
      } } : {}),
    };
  }
  return {
    ok: true, sesionId: d.sesionId ?? '', reservasCanceladas: d.reservasCanceladas ?? 0, porCorreo: d.porCorreo ?? 0,
    sinCorreo: d.sinCorreo ?? 0, correoFallido: d.correoFallido ?? 0, bonosSinDevolver: d.bonosSinDevolver ?? 0,
    asistenciasCorregidas: d.asistenciasCorregidas ?? 0, noVinoCorregidas: d.noVinoCorregidas ?? 0,
    penalizacionesAnuladas: d.penalizacionesAnuladas ?? 0, penalizacionesARevisar: d.penalizacionesARevisar ?? 0,
    cobrosPorRevisar: d.cobrosPorRevisar === true,
    asistenciasSinCorregir: d.asistenciasSinCorregir ?? 0, plataformaConVisita: d.plataformaConVisita ?? 0,
  };
}

export interface ClientaEnLista { id: string; nombre: string }
export interface FichaDeClienta extends ClientaEnLista {
  /** El nombre de pila y los apellidos por separado, para editarlos. */
  pila: string;
  apellidos: string;
  email: string | null;
  telefono: string | null;
  proximas: { sesionId: string; inicio: string; clase: string; enEspera: boolean }[];
  /** Su bono o su cuota: qué le queda y cómo está. Sin importes. */
  planes: { id: string; nombre: string; saldo: string; estado: EstadoContratada; hasta: string | null }[];
  /** Las últimas clases con la lista pasada, de la más reciente a la más antigua. */
  ultimas: { sesionId: string; inicio: string; clase: string; fila: EstadoFila }[];
}

export async function leerClientas(q: string): Promise<ClientaEnLista[]> {
  const res = await post('/api/gestion/clientes', { q });
  comprobar(res, 'clientes');
  return ((await res.json()) as { clientes: ClientaEnLista[] }).clientes;
}

export async function leerFichaClienta(id: string): Promise<FichaDeClienta> {
  const res = await post('/api/gestion/clientes', { id });
  comprobar(res, 'ficha');
  return ((await res.json()) as { ficha: FichaDeClienta }).ficha;
}

export interface ClientaParaApuntar extends ClientaEnLista { cobertura: { texto: string; sinCobertura: boolean } }

export async function leerClientasParaClase(sesionId: string, q: string): Promise<ClientaParaApuntar[]> {
  const res = await post('/api/gestion/clientes', { q, sesionId });
  comprobar(res, 'clientes');
  return ((await res.json()) as { clientes: ClientaParaApuntar[] }).clientes;
}

/**
 * Apunta a una clienta por la misma ruta que el panel. Nunca vende ni cobra nada (`claseSuelta` no se manda).
 * `reservaId` lo pone quien llama y lo repite al reintentar: el servidor no duplica la reserva.
 */
export async function apuntarEnClase(c: { sesionId: string; socioId: string; reservaId: string }):
  Promise<{ ok: true; enEspera: boolean } | { ok: false; error: string; sesionCaducada?: boolean }> {
  let res: Response;
  try {
    res = await guardar('/api/reservas/crear', { ...c, avisar: true, soloConCobertura: true });
  } catch (e) {
    const caducada = e instanceof ErrorGestion && e.tipo === 'sin-sesion';
    return { ok: false, error: caducada ? SESION_CADUCADA : SIN_RED_AL_MARCAR, ...(caducada ? { sesionCaducada: true } : {}) };
  }
  if (res.status === 401) return { ok: false, error: SESION_CADUCADA, sesionCaducada: true };
  const d = await res.json().catch(() => ({})) as { ok?: boolean; estado?: string; error?: unknown };
  if (!res.ok || !d.ok) return { ok: false, error: mensajeSeguro(d.error, 'No se ha apuntado. Vuelve a intentarlo.') };
  return { ok: true, enEspera: d.estado === 'LISTA_ESPERA' };
}
