// Tentare Bio: lo que el estudio elige (textos, bloques y diseño). Nombre, logo,
// redes, dirección, valoraciones y verificado salen de sus datos y no se copian.
// Puro y sin `@/`: lo ejecuta `node --test`.

import { canalesDelEstudio, hrefCanal, type CanalResuelto, type RedSocialId } from '../canales-estudio.ts';

export const BIO_TEXTO_MAX = 160;
export const BIO_ETIQUETA_MAX = 40;
export const BIO_SUBTITULO_MAX = 80;
export const BIO_BLOQUES_MAX = 20;
export const BIO_FOTOS_MAX = 9;
/** Público: solo copias hechas al publicar. */
export const BUCKET_BIO = 'bio-media';
/** Privado: lo que sube el estudio mientras edita. */
export const BUCKET_BORRADOR = 'bio-borrador';

export const DESTINOS = ['reservar', 'horario', 'bonos', 'equipo', 'estudio', 'app', 'whatsapp', 'llamar', 'correo', 'como-llegar'] as const;
export type Destino = (typeof DESTINOS)[number];
export const ETIQUETA_DESTINO: Record<Destino, string> = {
  reservar: 'Reserva tu clase', horario: 'Horario semanal', bonos: 'Tarifas y bonos', equipo: 'Nuestro equipo',
  estudio: 'El estudio', app: 'Abrir la app', whatsapp: 'Consultas por WhatsApp', llamar: 'Llámanos',
  correo: 'Envíanos un correo', 'como-llegar': 'Cómo llegar',
};

export const FONDOS = ['plano', 'degradado', 'imagen', 'video'] as const;
export const FORMAS = ['recto', 'redondo', 'contorno'] as const;
export const SOMBRAS = ['ninguna', 'suave', 'solida'] as const;
export const CABECERAS = ['portada', 'foto', 'banner', 'inmersiva'] as const;
export const TAMANOS = ['s', 'm', 'l'] as const;
export const VISTAS = ['normal', 'foto', 'miniatura', 'mosaico'] as const;

export interface DisenoBio {
  fondo: (typeof FONDOS)[number];
  fondoColor: string;
  fondoColor2: string;
  /** Imagen o vídeo de fondo: nombre de archivo, nunca una URL. */
  fondoArchivo: string | null;
  cabecera: (typeof CABECERAS)[number];
  cabeceraArchivo: string | null;
  titulo: (typeof TAMANOS)[number];
  forma: (typeof FORMAS)[number];
  sombra: (typeof SOMBRAS)[number];
  botonFondo: string;
  botonTexto: string;
  texto: string;
  /** Id de `TIPOGRAFIAS` (lib/student/apariencia.ts). */
  fuente: string;
  /** Color del botón de reservar; `null` = el del estudio. */
  marca: string | null;
  /** Solo se puede apagar en Estudio y Cadena: lo decide el servidor al pintar. */
  verMarca: boolean;
}

/** `hasta`: último día que se ve (para promociones); sin él, siempre. */
interface Base { id: string; visible: boolean; hasta?: string }
export interface Enlace extends Base {
  tipo: 'enlace';
  /** `null` = enlace propio (`url`). */
  destino: Destino | null;
  url: string | null;
  etiqueta: string;
  subtitulo: string;
  vista: (typeof VISTAS)[number];
  imagen: string | null;
}
export interface Fotos extends Base { tipo: 'cuadricula' | 'carrusel'; fotos: string[] }
export interface Incrustado extends Base { tipo: 'video' | 'spotify'; url: string }
/** Se rellenan solos con las clases y las tarifas del estudio. */
export type Vivo = (Base & { tipo: 'proximas' }) | (Base & { tipo: 'precios' }) | (Base & { tipo: 'prueba' });
/** Un título de sección, un párrafo o una pregunta frecuente. */
interface Letras extends Base { titulo: string; texto: string }
export type Escrito = (Letras & { tipo: 'titulo' }) | (Letras & { tipo: 'texto' }) | (Letras & { tipo: 'pregunta' });
export type Bloque = Enlace | Fotos | Incrustado | Vivo | Escrito;

export interface DocumentoBio { texto: string; verRedes: boolean; diseno: DisenoBio; bloques: Bloque[] }

export const DISENO_DE_SERIE: DisenoBio = {
  fondo: 'plano', fondoColor: '#f6f5f4', fondoColor2: '#e9ddd8', fondoArchivo: null, cabecera: 'portada', cabeceraArchivo: null,
  titulo: 'm', forma: 'redondo', sombra: 'suave', botonFondo: '#ffffff', botonTexto: '#1c1c1c', texto: '#1c1c1c',
  fuente: 'moderna', marca: null, verMarca: true,
};

export const enlaceNuevo = (id: string, destino: Destino | null): Enlace =>
  ({ id, tipo: 'enlace', visible: true, destino, url: null, etiqueta: '', subtitulo: '', vista: 'normal', imagen: null });

export const bioDeSerie = (): DocumentoBio => ({
  texto: '', verRedes: true, diseno: { ...DISENO_DE_SERIE },
  bloques: [
    enlaceNuevo('reservar', 'reservar'),
    { id: 'proximas', tipo: 'proximas', visible: true },
    { id: 'precios', tipo: 'precios', visible: true },
    enlaceNuevo('whatsapp', 'whatsapp'),
    enlaceNuevo('como-llegar', 'como-llegar'),
  ],
});

/** Aspectos listos: cambian colores, forma y letra; no tocan textos, bloques ni fotos. */
export const TEMAS = [
  { id: 'luz', nombre: 'Luz', diseno: { fondo: 'plano', fondoColor: '#f6f5f4', texto: '#1c1c1c', botonFondo: '#ffffff', botonTexto: '#1c1c1c', forma: 'redondo', sombra: 'suave', fuente: 'moderna', cabecera: 'portada' } },
  { id: 'noche', nombre: 'Noche', diseno: { fondo: 'plano', fondoColor: '#111214', texto: '#f5f5f5', botonFondo: '#1e2024', botonTexto: '#f5f5f5', forma: 'redondo', sombra: 'ninguna', fuente: 'moderna', cabecera: 'portada' } },
  { id: 'editorial', nombre: 'Editorial', diseno: { fondo: 'plano', fondoColor: '#fbf8f3', texto: '#22201c', botonFondo: '#ffffff', botonTexto: '#22201c', forma: 'recto', sombra: 'ninguna', fuente: 'editorial', cabecera: 'portada' } },
  { id: 'foto', nombre: 'Foto', diseno: { fondo: 'degradado', fondoColor: '#3a2d27', fondoColor2: '#15110f', texto: '#ffffff', botonFondo: '#ffffff', botonTexto: '#1c1c1c', forma: 'redondo', sombra: 'suave', fuente: 'elegante', cabecera: 'inmersiva' } },
  { id: 'arena', nombre: 'Arena', diseno: { fondo: 'plano', fondoColor: '#efe6da', texto: '#3a2e22', botonFondo: '#fbf7f1', botonTexto: '#3a2e22', forma: 'redondo', sombra: 'suave', fuente: 'redonda', cabecera: 'foto' } },
  { id: 'minimo', nombre: 'Mínimo', diseno: { fondo: 'plano', fondoColor: '#ffffff', texto: '#111111', botonFondo: '#ffffff', botonTexto: '#111111', forma: 'contorno', sombra: 'ninguna', fuente: 'nitida', cabecera: 'foto' } },
] as const satisfies readonly { id: string; nombre: string; diseno: Partial<DisenoBio> }[];

const recortar = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const uno = <T extends string>(v: unknown, opciones: readonly T[], serie: T): T => ((opciones as readonly unknown[]).includes(v) ? (v as T) : serie);
const color = (v: unknown, serie: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : serie);

/** Solo https: nada de `javascript:`, `data:` ni enlaces sin cifrar en una página con la marca del estudio. */
export function urlPropia(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}

// Las imágenes y el vídeo se guardan como nombre de archivo, nunca como URL: así no se puede meter una de fuera
// que siga a quien visita la página. El prefijo `<publicación>__` lo pone el servidor a la copia pública.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ARCHIVO = new RegExp(`^(${UUID}__)?${UUID}\\.(jpe?g|png|webp|mp4|webm)$`);
export const archivo = (v: unknown): string | null => (typeof v === 'string' && ARCHIVO.test(v) ? v : null);
export const sinPublicacion = (nombre: string) => nombre.replace(/^.*__/, '');

export type Embebido = { proveedor: 'youtube' | 'tiktok' | 'spotify'; src: string };

/** El enlace que pega el estudio → la dirección del reproductor. Solo esos tres. */
export function embebidoDe(v: string): Embebido | null {
  const limpia = urlPropia(v);
  if (!limpia) return null;
  const u = new URL(limpia);
  const host = u.hostname.replace(/^(www|m|open)\./, '');
  if (host === 'youtube.com' || host === 'youtu.be') {
    const id = host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') ?? u.pathname.match(/^\/shorts\/([^/]+)/)?.[1] ?? '';
    return /^[\w-]{11}$/.test(id) ? { proveedor: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}` } : null;
  }
  if (host === 'tiktok.com') {
    const id = u.pathname.match(/\/video\/(\d{10,25})/)?.[1];
    return id ? { proveedor: 'tiktok', src: `https://www.tiktok.com/embed/v2/${id}` } : null;
  }
  if (host === 'spotify.com') {
    const m = u.pathname.match(/^(?:\/intl-[a-z]{2})?\/(track|album|playlist|artist|show|episode)\/([A-Za-z0-9]{10,40})$/);
    return m ? { proveedor: 'spotify', src: `https://open.spotify.com/embed/${m[1]}/${m[2]}` } : null;
  }
  return null;
}

function leerDiseno(v: unknown): DisenoBio {
  const d = (v ?? {}) as Record<string, unknown>;
  const s = DISENO_DE_SERIE;
  return {
    fondo: uno(d.fondo, FONDOS, s.fondo), fondoColor: color(d.fondoColor, s.fondoColor), fondoColor2: color(d.fondoColor2, s.fondoColor2),
    fondoArchivo: archivo(d.fondoArchivo), cabecera: uno(d.cabecera, CABECERAS, s.cabecera), cabeceraArchivo: archivo(d.cabeceraArchivo),
    titulo: uno(d.titulo, TAMANOS, s.titulo), forma: uno(d.forma, FORMAS, s.forma), sombra: uno(d.sombra, SOMBRAS, s.sombra),
    botonFondo: color(d.botonFondo, s.botonFondo), botonTexto: color(d.botonTexto, s.botonTexto), texto: color(d.texto, s.texto),
    fuente: /^[a-z]{1,20}$/.test(String(d.fuente)) ? String(d.fuente) : s.fuente, marca: typeof d.marca === 'string' && /^#[0-9a-f]{6}$/i.test(d.marca) ? d.marca.toLowerCase() : null, verMarca: d.verMarca !== false,
  };
}

function leerBloque(v: unknown): Bloque | null {
  const b = v as Record<string, unknown> | null;
  const id = recortar(b?.id, 64);
  if (!b || !id) return null;
  const hasta = typeof b.hasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.hasta) ? { hasta: b.hasta } : null;
  const comun = { id, visible: b.visible !== false, ...hasta };
  if (b.tipo === 'proximas' || b.tipo === 'precios' || b.tipo === 'prueba') return { ...comun, tipo: b.tipo } as Vivo;
  if (b.tipo === 'titulo' || b.tipo === 'texto' || b.tipo === 'pregunta') {
    return { ...comun, tipo: b.tipo, titulo: recortar(b.titulo, BIO_ETIQUETA_MAX), texto: recortar(b.texto, BIO_TEXTO_MAX) } as Escrito;
  }
  if (b.tipo === 'enlace') {
    const destino = (DESTINOS as readonly unknown[]).includes(b.destino) ? (b.destino as Destino) : null;
    const url = destino ? null : urlPropia(b.url);
    const etiqueta = recortar(b.etiqueta, BIO_ETIQUETA_MAX);
    if (!destino && (b.destino != null || !url || !etiqueta)) return null;
    return { ...comun, tipo: 'enlace', destino, url, etiqueta, subtitulo: recortar(b.subtitulo, BIO_SUBTITULO_MAX), vista: uno(b.vista, VISTAS, 'normal'), imagen: archivo(b.imagen) };
  }
  if (b.tipo === 'cuadricula' || b.tipo === 'carrusel') {
    const fotos = (Array.isArray(b.fotos) ? b.fotos : []).flatMap((f) => archivo(f) ?? []).slice(0, BIO_FOTOS_MAX);
    return { ...comun, tipo: b.tipo, fotos };
  }
  if (b.tipo === 'video' || b.tipo === 'spotify') {
    const e = typeof b.url === 'string' ? embebidoDe(b.url) : null;
    if (!e || (b.tipo === 'spotify') !== (e.proveedor === 'spotify')) return null;
    return { ...comun, tipo: b.tipo, url: (b.url as string).trim() };
  }
  return null;
}

/** Lo guardado o enviado (jsonb) leído con desconfianza. Lo que no se entiende se descarta. */
export function leerDocumentoBio(dato: unknown): DocumentoBio {
  const d = dato as { texto?: unknown; bloques?: unknown; verRedes?: unknown; diseno?: unknown } | null;
  if (!d || typeof d !== 'object' || !Array.isArray(d.bloques)) return bioDeSerie();
  const vistos = new Set<string>();
  const bloques = d.bloques.flatMap((bruto): Bloque[] => {
    const b = leerBloque(bruto);
    if (!b || vistos.has(b.id)) return [];
    vistos.add(b.id);
    return [b];
  });
  return { texto: recortar(d.texto, BIO_TEXTO_MAX), verRedes: d.verRedes !== false, diseno: leerDiseno(d.diseno), bloques: bloques.slice(0, BIO_BLOQUES_MAX) };
}

/** El mismo documento con cada nombre de archivo pasado por `f`. */
export function conArchivos(doc: DocumentoBio, f: (nombre: string) => string): DocumentoBio {
  const uno = (n: string | null) => (n ? f(n) : null);
  return {
    ...doc,
    diseno: { ...doc.diseno, fondoArchivo: uno(doc.diseno.fondoArchivo), cabeceraArchivo: uno(doc.diseno.cabeceraArchivo) },
    bloques: doc.bloques.map((b) => ('fotos' in b ? { ...b, fotos: b.fotos.map(f) } : b.tipo === 'enlace' ? { ...b, imagen: uno(b.imagen) } : b)),
  };
}

export function archivosDe(doc: DocumentoBio): string[] {
  const todos: string[] = [];
  conArchivos(doc, (n) => { todos.push(n); return n; });
  return [...new Set(todos)];
}

export const vigente = (b: { hasta?: string }, ahora = new Date()): boolean =>
  !b.hasta || new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(ahora) <= b.hasta;

/** Lo que puede salir hacia quien visita: ni bloques ocultos ni archivos que la página no llega a enseñar. */
export function paraPublicar(doc: DocumentoBio): DocumentoBio {
  const conFondo = doc.diseno.fondo === 'imagen' || doc.diseno.fondo === 'video';
  return {
    ...doc,
    diseno: { ...doc.diseno, fondoArchivo: conFondo ? doc.diseno.fondoArchivo : null },
    bloques: doc.bloques.filter((b) => b.visible && vigente(b)).map((b) => (b.tipo === 'enlace' && b.vista === 'normal' ? { ...b, imagen: null } : b)),
  };
}

/** Para saber si hay algo sin publicar. */
export const comparable = (doc: DocumentoBio) => JSON.stringify(paraPublicar(conArchivos(doc, sinPublicacion)));

export const urlsPublicas = (doc: DocumentoBio, supabaseUrl: string, studioId: string): Record<string, string> =>
  Object.fromEntries(archivosDe(doc).map((n) => [n, `${supabaseUrl}/storage/v1/object/public/${BUCKET_BIO}/${studioId}/${n}`]));

export function moverBloque(bloques: Bloque[], id: string, hasta: number): Bloque[] {
  const de = bloques.findIndex((b) => b.id === id);
  if (de < 0 || hasta < 0 || hasta >= bloques.length || de === hasta) return bloques;
  const copia = [...bloques];
  copia.splice(hasta, 0, ...copia.splice(de, 1));
  return copia;
}

export interface EstudioBio {
  slug: string;
  telefono?: string | null;
  email?: string | null;
  direccion?: string | null;
  ciudad?: string | null;
  sitioWeb?: string | null;
  redesSociales?: Partial<Record<RedSocialId, string>> | null;
}

/** `null` = al estudio le falta el dato: el enlace no se pinta (nunca un botón que no lleva a nada). */
export function hrefDestino(destino: Destino, s: EstudioBio): string | null {
  const reservar = (tab: string) => `/reservar/${encodeURIComponent(s.slug)}?tab=${tab}&ref=bio`;
  switch (destino) {
    case 'reservar': case 'horario': return reservar('clases');
    case 'bonos': return reservar('planes');
    case 'equipo': return reservar('equipo');
    case 'estudio': return reservar('estudio');
    case 'app': return `/portal/${encodeURIComponent(s.slug)}`;
    case 'whatsapp': return hrefCanal('whatsapp', s.redesSociales?.whatsapp);
    case 'llamar': {
      const n = (s.telefono ?? '').replace(/[^\d+]/g, '');
      return n.length >= 6 ? `tel:${n}` : null;
    }
    case 'correo': return /^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(s.email ?? '') ? `mailto:${s.email}` : null;
    case 'como-llegar': {
      if (!s.direccion?.trim()) return null;
      return `https://maps.apple.com/?q=${encodeURIComponent([s.direccion, s.ciudad].filter(Boolean).join(', '))}`;
    }
  }
}

export const hrefEnlace = (e: Enlace, s: EstudioBio): string | null => (e.destino ? hrefDestino(e.destino, s) : urlPropia(e.url));
export const tituloEnlace = (e: Enlace): string => e.etiqueta || (e.destino ? ETIQUETA_DESTINO[e.destino] : '');

/** Las redes publicadas del estudio. WhatsApp no se repite si ya es un bloque. */
export function redesVisibles(doc: DocumentoBio, s: EstudioBio): CanalResuelto[] {
  if (!doc.verRedes) return [];
  const hayBloque = doc.bloques.some((b) => b.visible && b.tipo === 'enlace' && b.destino === 'whatsapp');
  return canalesDelEstudio(s).filter((c) => !(hayBloque && c.id === 'whatsapp'));
}

// ── Lo que sale solo en la cabecera ─────────────────────────────────────────

export const VALORACIONES_MINIMAS = 5;

/** Media de las valoraciones de clase del estudio entero; `null` hasta tener suficientes. */
export function resumenValoraciones(puntuaciones: number[]): { media: number; total: number } | null {
  if (puntuaciones.length < VALORACIONES_MINIMAS) return null;
  return { media: Math.round((puntuaciones.reduce((a, b) => a + b, 0) / puntuaciones.length) * 10) / 10, total: puntuaciones.length };
}

/** Tick azul: cobros de Stripe activos Y suscripción de pago al día (ni gratis ni prueba). */
export const verificado = (s: { subscriptionStatus: string | null; subscriptionId: string | null }, cobrosActivos: boolean): boolean =>
  cobrosActivos && s.subscriptionStatus === 'active' && !!s.subscriptionId;

/** Ocultar la marca de Tentare: solo Estudio y Cadena pagando. Founding Studio, nunca. */
export const puedeOcultarMarca = (s: { plan: string | null; subscriptionStatus: string | null }): boolean =>
  (s.plan === 'ESTUDIO' || s.plan === 'CADENA') && ['active', 'past_due', 'trialing'].includes(s.subscriptionStatus ?? '');
