// «Cerrar sesión» en este dispositivo no espera al servidor, tampoco con la sesión caducada.
//
// auth-js la quita del navegador al final: antes espera a `/logout` y, si el token ha caducado, a renovarlo. Con la red
// congelada, quien había salido seguía dentro (más de 20 s, o 40 con el token caducado; sin red, ni eso: se rendía y la
// dejaba puesta), y lo que llegaba tarde se encontraba ya con la sesión de la persona siguiente.
//
// Aquí el orden es el contrario: se lee la sesión, se quita en el acto y al servidor se le avisa aparte, con lo leído.
//
// Lo que auth-js tuviera a medias puede contestar después, con otra persona ya dentro. Por eso, además:
//   · Una sesión cerrada aquí no se vuelve a guardar (una renovación o un cambio de datos que llegan tarde).
//   · Un «esa sesión ya no existe» de quien salió no quita la de quien está dentro.
//   · El aviso de que se ha cerrado sale en el acto. Durante el arranque, auth-js lo guarda hasta que la red conteste: la
//     pantalla seguía como si nada y el aviso llegaba cuando ya había entrado la siguiente.
//
// Sin red el servidor no se entera, como siempre; pero en este dispositivo ya no queda con qué entrar.
//
// Solo `scope: 'local'`. Cerrar las de los demás dispositivos sí tiene que saber si ha funcionado.
//
// ⚠️ Usa funciones de auth-js que no son públicas: es la única forma de quitar la sesión Y avisar a la pantalla y a las otras
// pestañas sin pasar por la red. Si una versión las quita, esto se aparta (cierra como antes) y cerrar-aqui.test.ts falla.
//
// Sin `@/`: así lo prueba `node --test`.

import { AuthRetryableFetchError, type AuthClient } from '@supabase/auth-js';

/** `AuthClient` se exporta como valor, no como tipo. */
type Cliente = InstanceType<typeof AuthClient>;

interface PorDentro {
  url: string;
  headers: Record<string, string>;
  fetch: typeof fetch;
  storageKey: string;
  storage: { getItem(clave: string): string | null | Promise<string | null> };
  _removeSession: () => Promise<void>;
  _saveSession: (sesion: Guardada) => Promise<void>;
  _notifyAllSubscribers: (evento: string, sesion: unknown, difundir?: boolean) => Promise<void>;
  /** Los avisos que auth-js aparta mientras arranca; `null` cuando ya ha arrancado. */
  _pendingInitNotifications: unknown[] | null;
}
interface Guardada { access_token?: string; refresh_token?: string; expires_at?: number }

/** Lo que se retiene a quien sale, ya sin sesión, para que la renovación previa al aviso no se corte al cambiar de página. */
const ESPERA_MS = 2000;
/** Con el token caducado el `/logout` sale detrás de la renovación, y quien cambia de página antes lo pierde: se le espera más. */
const VECES_POR_EL_AVISO = 5;
/** Lo que auth-js: a punto de caducar ya cuenta como caducado, porque el reloj del dispositivo puede ir atrasado. */
const MARGEN_MS = 90_000;

/** De qué sesión es un token: la misma antes y después de renovarlo. */
function sesionDe(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    const datos = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { session_id?: string };
    return datos.session_id ?? token;
  } catch { return token; }
}

async function guardada(c: PorDentro): Promise<Guardada | null> {
  try { return JSON.parse(await c.storage.getItem(c.storageKey) ?? 'null') as Guardada | null; } catch { return null; }
}

/** Con el token caducado el servidor no acepta el cierre: se renueva solo para poder cerrarla, y no se guarda en ningún sitio. */
async function avisarAlServidor(c: PorDentro, sesion: Guardada | null): Promise<void> {
  try {
    let token = sesion?.access_token;
    if (token && sesion?.expires_at && sesion.expires_at * 1000 <= Date.now() + MARGEN_MS) {
      const r = await c.fetch(`${c.url}/token?grant_type=refresh_token`, {
        method: 'POST', headers: { ...c.headers, 'Content-Type': 'application/json;charset=UTF-8' },
        body: JSON.stringify({ refresh_token: sesion.refresh_token }), keepalive: true,
      });
      token = r.ok ? (await r.json() as Guardada).access_token : undefined;
    }
    if (!token) return;
    // `keepalive`: casi todas las salidas cambian de página enseguida. Su respuesta no cambia nada aquí.
    void c.fetch(`${c.url}/logout?scope=local`, { method: 'POST', headers: { ...c.headers, Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
  } catch { /* sin red */ }
}

// Las cerradas se comparten entre pestañas: la otra también puede tener algo en camino. Son identificadores, no credenciales.
const CERRADAS = 'tentare:sesiones-cerradas';
function cerradasEnElNavegador(): string[] {
  try { return JSON.parse(localStorage.getItem(CERRADAS) ?? '[]') as string[]; } catch { return []; }
}
function apuntarCerrada(sesion: string): void {
  try { localStorage.setItem(CERRADAS, JSON.stringify([...cerradasEnElNavegador().slice(-19), sesion])); } catch { /* sin almacenamiento */ }
}

/** Lo que de verdad se quita del navegador: de quién era y qué sesión. */
export interface SesionQuitada { quien: string; sesion: string | null }
const alQuitar = new WeakMap<object, (s: SesionQuitada) => void>();
/** Solo avisa a la pestaña que la quita, no a las que se enteran: una sin sesión no tiene nada que soltar. */
export function alQuitarSesion(auth: object, hacer: (s: SesionQuitada) => void): void { alQuitar.set(auth, hacer); }

const duenoGuardado = (crudo: unknown): { quien: string; sesion: string | null } | null => {
  try {
    const s = JSON.parse(typeof crudo === 'string' ? crudo : 'null') as { access_token?: string; user?: { id?: string } } | null;
    return s?.user?.id ? { quien: s.user.id, sesion: sesionDe(s.access_token) ?? null } : null;
  } catch { return null; }
};
const atrasadas = new Set<{ ambito: 'panel' | 'alumna'; es: (usuario: string) => boolean }>();
/** ¿`usuario` es quien está guardado en ESA app, pero esta pestaña sigue enseñando a otra persona? Entonces no es quien pide salir. */
export const esDeOtraPestana = (usuario: string | null, ambito: 'panel' | 'alumna'): boolean =>
  !!usuario && [...atrasadas].some((a) => a.ambito === ambito && a.es(usuario));

/** Cambia el `signOut({ scope: 'local' })` de este cliente. Devuelve el mismo. */
export function cerrarAqui<T extends Cliente>(auth: T, esperaMs = ESPERA_MS): T {
  const c = auth as unknown as PorDentro;
  if ([c._removeSession, c._saveSession, c._notifyAllSubscribers, c.fetch].some((f) => typeof f !== 'function')) return auth;
  const [deLaLibreria, guardar, avisar, pedir] = [auth.signOut.bind(auth), c._saveSession.bind(auth), c._notifyAllSubscribers.bind(auth), c.fetch];
  const cerradas = new Set<string>();
  /** Cierres cuyo aviso aún no ha salido. */
  let cerrando = 0;

  c._saveSession = async (sesion) => {
    // «Como si no hubiera red» es el único fallo con el que auth-js no toca lo que haya guardado.
    const suya = sesionDe(sesion.access_token) ?? '';
    if (cerradas.has(suya) || cerradasEnElNavegador().includes(suya)) throw new AuthRetryableFetchError('La sesión se ha cerrado en este dispositivo', 0);
    // Solo cuenta como entrar si aquí había otra cuenta o ninguna: renovar la que ya está guardada no es entrar.
    const id = (sesion as { user?: { id?: string } }).user?.id;
    if (id && leer()?.quien !== id) puestaAqui = id;
    return guardar(sesion);
  };
  c.fetch = async (url, init) => {
    const r = await pedir(url, init);
    if (r.ok || !String(url).startsWith(`${c.url}/user`)) return r;
    const suya = sesionDe(new Headers(init?.headers).get('Authorization')?.replace(/^Bearer /, ''));
    const dentro = sesionDe((await guardada(c))?.access_token);
    if (dentro && suya !== dentro) throw new TypeError('La respuesta es de una sesión que ya no está en este dispositivo');
    return r;
  };
  // A quién enseña esta pestaña: lo que había al cargar y lo último que se le ha contado.
  const leer = () => duenoGuardado(c.storage.getItem(c.storageKey));
  let vista = leer()?.quien ?? null;
  /** La última que ha guardado ESTA pestaña: entrar aquí guarda; enterarse de lo de otra, no. */
  let puestaAqui: string | null = null;
  const atrasada = (usuario: string) => !!vista && vista !== usuario && leer()?.quien === usuario;
  atrasadas.add({ ambito: c.storageKey === 'sb-portal-auth' ? 'alumna' : 'panel', es: atrasada });
  const quitar = c._removeSession.bind(c);
  c._removeSession = () => {
    const antes = leer();
    const hecho = quitar();
    if (antes) alQuitar.get(auth)?.(antes);
    return hecho;
  };

  c._notifyAllSubscribers = (evento, sesion, difundir) => {
    const id = (sesion as { user?: { id?: string } } | null)?.user?.id;
    // De una persona a otra solo se pasa entrando aquí. Un aviso de otra pestaña, o una renovación que traiga otra cuenta,
    // no cambia a quién enseña esta (no toda pantalla se repinta con ellos).
    if (id) { if (!vista || (evento !== 'TOKEN_REFRESHED' && puestaAqui === id)) vista = id; }
    else if (evento === 'SIGNED_OUT') vista = null;
    if (!cerrando || evento !== 'SIGNED_OUT') return avisar(evento, sesion, difundir);
    cerrando -= 1;
    // Mirar si toca apartarlo es lo primero que hace, y sin esperar a nada: al volver de la llamada ya se ha repartido.
    const apartados = c._pendingInitNotifications;
    c._pendingInitNotifications = null;
    const repartido = avisar(evento, sesion, difundir);
    c._pendingInitNotifications = apartados;
    return repartido;
  };

  auth.signOut = async (opciones) => {
    if (opciones?.scope !== 'local') return deLaLibreria(opciones);
    const sesion = await guardada(c);
    // Pestaña atrasada: la guardada es de otra persona. No se toca, y se recarga para enseñar quién está dentro. Sin
    // avisar a las pantallas: seguirían pintando lo de antes y el segundo intento ya pasaría por suyo.
    const dentro = (sesion as { user?: { id?: string } } | null)?.user?.id;
    if (dentro && atrasada(dentro)) {
      if (typeof window !== 'undefined') window.location?.reload();
      return { error: new AuthRetryableFetchError('En este dispositivo ha entrado otra cuenta', 0) };
    }
    const cerrada = sesionDe(sesion?.access_token);
    if (cerrada) { cerradas.add(cerrada); apuntarCerrada(cerrada); }
    cerrando += 1;
    const quitada = c._removeSession();
    const conPlazo = async (algo: Promise<unknown>, ms: number) => {
      let plazo: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([algo, new Promise<void>((ok) => { plazo = setTimeout(ok, ms); })]).finally(() => clearTimeout(plazo));
    };
    const aviso = avisarAlServidor(c, sesion);
    // Con plazo también para `quitada`: ya no está en el navegador, pero espera a cada pantalla que escucha.
    await conPlazo(Promise.all([quitada, aviso]), esperaMs);
    // `aviso` acaba al PEDIR el cierre, no al contestarlo: solo se alarga si la renovación va lenta.
    await conPlazo(aviso, esperaMs * VECES_POR_EL_AVISO);
    return { error: null };
  };
  return auth;
}
