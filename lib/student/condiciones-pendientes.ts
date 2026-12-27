// Condiciones del estudio pendientes (alta hecha por el equipo, sin firma): la app las pide antes de reservar o comprar,
// con la misma regla que /reservar (ficha sin aceptación). La aceptación la graba el servidor en la ficha del token.

export interface SinAceptar { id: string; nombre: string; privacidad: string; terminos: string }

export const MENSAJE_CONDICIONES = 'Para continuar hay que comprobar que has aceptado las condiciones del estudio. Inténtalo de nuevo.';

type Puerta = () => Promise<boolean>;
let puerta: Puerta | null = null;
let enCurso: Promise<boolean> | null = null;

/** La registra la pantalla que sabe pedirlas; devuelve cómo quitarla. */
export function registrarPuertaCondiciones(p: Puerta): () => void {
  puerta = p;
  return () => { if (puerta === p) puerta = null; };
}

/** `false` = le faltan y no las ha aceptado. */
export async function condicionesAceptadas(): Promise<boolean> {
  if (!puerta) return true;
  // Una sola hoja: quien pregunte mientras está abierta recibe la misma respuesta.
  enCurso ??= puerta().finally(() => { enCurso = null; });
  return enCurso;
}

/** `fetch` de reservar o comprar: si le faltan las condiciones y no las acepta, la petición no sale. */
export async function fetchConCondiciones(url: string, init: RequestInit): Promise<Response> {
  if (!(await condicionesAceptadas())) {
    return new Response(JSON.stringify({ error: MENSAJE_CONDICIONES }), { status: 422, headers: { 'Content-Type': 'application/json' } });
  }
  return fetch(url, init);
}

/** De lo que trae el catálogo, quién tiene que aceptar. `null` = nadie: sin ficha (la crea el alta) o ya aceptadas. */
export function sinAceptar(d: {
  socia?: { socio?: { id?: string; nombre?: string | null; aceptacionContrato?: unknown } | null } | null;
  studio?: { politicaPrivacidad?: string | null; terminosServicio?: string | null } | null;
} | null | undefined): SinAceptar | null {
  const s = d?.socia?.socio;
  if (!s?.id || s.aceptacionContrato) return null;
  return { id: s.id, nombre: s.nombre ?? '', privacidad: d?.studio?.politicaPrivacidad ?? '', terminos: d?.studio?.terminosServicio ?? '' };
}

type Catalogo = Parameters<typeof sinAceptar>[0];

/** Lee quién tiene que aceptar. Ante la duda (sin sesión, fallo, o la cuenta cambia mientras se lee): `'desconocido'`. */
export async function leerCondiciones(deps: {
  quien: () => Promise<string | null>;
  catalogo: (forzar: boolean) => Promise<Catalogo>;
  /** Quién ya consta que aceptó (no se vuelve a pedir nunca): responde al momento y el toque de pagar no caduca. */
  aceptadas?: Set<string>;
}): Promise<SinAceptar | null | 'desconocido'> {
  try {
    const antes = await deps.quien();
    if (!antes) return 'desconocido';
    if (deps.aceptadas?.has(antes)) return null;
    let d = await deps.catalogo(false);
    // Sin ficha a la vista se vuelve a preguntar: lo guardado puede ser de antes de tenerla.
    if (!d?.socia?.socio?.id) d = await deps.catalogo(true);
    if (!d || (await deps.quien()) !== antes) return 'desconocido';
    if (d.socia?.socio?.aceptacionContrato) deps.aceptadas?.add(antes);
    return sinAceptar(d);
  } catch {
    return 'desconocido';
  }
}

/** Graba la aceptación solo si la sesión sigue siendo la de quien leyó las condiciones. */
export async function aceptarCondiciones<R extends { ok: boolean }>(
  visto: SinAceptar,
  deps: { leer: () => Promise<SinAceptar | null | 'desconocido'>; guardar: () => Promise<R> },
): Promise<R | 'otra-cuenta'> {
  const ahora = await deps.leer();
  if (!ahora || ahora === 'desconocido' || ahora.id !== visto.id) return 'otra-cuenta';
  return deps.guardar();
}
