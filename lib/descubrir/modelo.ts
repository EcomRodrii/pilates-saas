// «Descubrir» en la app Tentare: para quien la instala sin tener estudio (7-dic-2026).
// Lo que comparten el servidor y la pantalla, sin `@/` para probarlo con `node --test`.
import { familiaDeClase } from '../imagenes-por-defecto.ts';
import { PROVINCIAS, provinciaDeCp } from '../geo/provincias.ts';
import { diaEnEstudio } from '../calendario-hora-estudio.ts';
import { franjaLocalDe, masDias } from '../utils.ts';
import type { Tarifa } from './ficha-google.ts';

/** Lo que nunca sale: sin dirección web, página oculta, de demostración o quitado de la app. */
export function sinLosOcultos<Q>(consulta: Q): Q {
  // El tipo del constructor de supabase-js es demasiado hondo para un genérico: se estrecha a lo que se usa.
  const q = consulta as unknown as { not(col: string, op: string, v: unknown): typeof q };
  return q.not('slug', 'is', null).not('pagina_publica_oculta', 'is', true)
    .not('es_demo', 'is', true).not('excluir_de_metricas', 'is', true).not('visible_en_app', 'is', false) as unknown as Q;
}

/**
 * ¿Sale este estudio? El buscador y la app (`conPausados` falso): no si está en pausa por abandono, y exigen clases
 * por delante. La ficha web (`conPausados` verdadero): un estudio en pausa se ve —con su aviso y sin reservar— aunque
 * no tenga clases por delante; uno activo sin clases sigue sin salir.
 */
export function fichaWebVisible(e: { id: string; conClases: boolean }, pausados: ReadonlySet<string>, conPausados: boolean): boolean {
  if (!conPausados) return e.conClases && !pausados.has(e.id);
  return e.conClases || pausados.has(e.id);
}

export type Disciplina = 'reformer' | 'mat' | 'yoga' | 'maquina' | 'hiit' | 'embarazo';

export const DISCIPLINAS: readonly { id: Disciplina; nombre: string; foto: string }[] = [
  { id: 'reformer', nombre: 'Reformer', foto: '/landing/fotos/reformers-madera-tapizado-negro-plazas-1024.webp' },
  { id: 'mat', nombre: 'Mat', foto: '/por-defecto/clase-mat.webp' },
  { id: 'yoga', nombre: 'Yoga', foto: '/por-defecto/clase-yoga.webp' },
  { id: 'maquina', nombre: 'Máquinas', foto: '/por-defecto/clase-maquina.webp' },
  { id: 'hiit', nombre: 'Fuerza', foto: '/por-defecto/clase-hiit.webp' },
  { id: 'embarazo', nombre: 'Embarazo', foto: '/por-defecto/estudio-banner.webp' },
];

export const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/** La disciplina por el nombre de la clase; `null` si no se sabe («Pilates» a secas). */
export function disciplinaDe(nombre: string | null | undefined): Disciplina | null {
  if (/embaraz|prenatal|pre natal|pos-?parto|post-?parto|posnatal|postnatal/.test(sinTildes(nombre ?? ''))) return 'embarazo';
  const familia = familiaDeClase(nombre);
  return familia === 'generica' ? null : familia;
}

/**
 * Lo que le falta a un estudio para salir en el buscador (decisión del fundador, 8-dic-2026): dirección, alguien en el
 * equipo y alguna clase por delante. El servidor filtra con esto y las pantallas del estudio lo dicen. Vacío = sale.
 */
export function faltaParaSalir(e: { direccion: string | null | undefined; conEquipo: boolean; conClases: boolean }): string[] {
  return [
    !e.direccion?.trim() && 'la dirección',
    !e.conEquipo && 'un instructor',
    !e.conClases && 'clases programadas',
  ].filter((x): x is string => x !== false);
}

export const fraseFalta = (falta: string[]) => `Te falta ${falta.join(', ').replace(/, ([^,]*)$/, ' y $1')}.`;

export interface ClaseProxima {
  id: string;
  inicio: string;
  nombre: string;
  disciplina: Disciplina | null;
  libres: number;
}

export interface EstudioDescubrir {
  slug: string;
  nombre: string;
  ciudad: string | null;
  /** Las dos primeras cifras del código postal, o `null` si no se sabe dónde está. */
  provincia: string | null;
  color: string | null;
  icono?: string;
  /** Para situarlo en el mapa: su dirección y, si las tiene guardadas, sus coordenadas. */
  direccion?: string | null;
  lat?: number | null;
  lng?: number | null;
  /** Solo una foto SUYA; sin ella, la pantalla pinta su color. */
  foto: string | null;
  disciplinas: Disciplina[];
  /** Las de los próximos 7 días con plaza libre, por hora. */
  clases: ClaseProxima[];
  /** Paga Tentare: sale con «Recomendado» y por delante. */
  recomendado?: boolean;
}

// Otras formas de escribir una provincia, para quien no puso código postal.
const ALIAS: Record<string, string> = {
  vizcaya: '48', bilbao: '48', guipuzcoa: '20', 'san sebastian': '20', donostia: '20', vitoria: '01', araba: '01',
  gerona: '17', lerida: '25', orense: '32', 'la coruna': '15', coruna: '15', baleares: '07', 'islas baleares': '07', mallorca: '07',
  'palma de mallorca': '07', palma: '07', ibiza: '07', menorca: '07', tenerife: '38', 'gran canaria': '35',
  'las palmas de gran canaria': '35', lanzarote: '35', fuerteventura: '35', alacant: '03', castello: '12', pamplona: '31',
  oviedo: '33', gijon: '33', santander: '39', logrono: '26',
};

/** «barakaldo, bizkaia» → «Barakaldo». */
function ciudadLimpia(ciudad: string | null | undefined): string | null {
  const t = (ciudad ?? '').split(/[,(]/)[0].trim().replace(/\s+/g, ' ');
  if (!t) return null;
  if (t !== t.toLowerCase() && t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, s: string, l: string) => s + l.toUpperCase())
    .replace(/ (De|Del|La|Las|Los|Y)(?= )/g, (m) => m.toLowerCase());
}

export function lugarDe(codigoPostal: string | null | undefined, ciudad: string | null | undefined): { ciudad: string | null; provincia: string | null } {
  const limpia = ciudadLimpia(ciudad);
  if (provinciaDeCp(codigoPostal)) return { ciudad: limpia, provincia: (codigoPostal as string).trim().slice(0, 2) };
  for (const trozo of (ciudad ?? '').split(/[,()]/).map(sinTildes).filter(Boolean)) {
    // `hasOwn`: el texto puede venir del buscador, y «constructor» no es una provincia.
    const provincia = (Object.hasOwn(ALIAS, trozo) ? ALIAS[trozo] : undefined) ?? Object.keys(PROVINCIAS).find((c) => sinTildes(PROVINCIAS[c].nombre) === trozo);
    if (provincia) return { ciudad: limpia, provincia };
  }
  return { ciudad: limpia, provincia: null };
}

export interface Lugar { nombre: string; provincia: string | null; estudios: number }

/** Las ciudades donde hay estudios, de más a menos. */
export function ciudadesDe(estudios: readonly EstudioDescubrir[], texto = ''): Lugar[] {
  const por = new Map<string, Lugar>();
  for (const e of estudios) {
    const nombre = e.ciudad ?? (e.provincia ? PROVINCIAS[e.provincia]?.nombre : null);
    if (!nombre) continue;
    const clave = sinTildes(nombre);
    const hay = por.get(clave);
    if (hay) { hay.estudios++; hay.provincia ??= e.provincia; } else por.set(clave, { nombre, provincia: e.provincia, estudios: 1 });
  }
  const t = sinTildes(texto);
  return [...por.values()]
    .filter((l) => !t || sinTildes(l.nombre).includes(t) || (l.provincia && sinTildes(PROVINCIAS[l.provincia].nombre).includes(t)))
    .sort((a, b) => b.estudios - a.estudios || a.nombre.localeCompare(b.nombre, 'es'));
}

export interface Filtros {
  /** «Cerca de ti» = la misma provincia. */
  lugar?: { nombre: string; provincia: string | null } | null;
  texto?: string;
  cuando?: 'hoy' | 'manana' | null;
  tarde?: boolean;
  disciplinas?: readonly Disciplina[];
}

export function estaEnLugar(e: EstudioDescubrir, lugar: Filtros['lugar']): boolean {
  if (!lugar) return true;
  if (lugar.provincia) return e.provincia === lugar.provincia;
  return sinTildes(e.ciudad ?? '') === sinTildes(lugar.nombre);
}

export interface Resultado { estudio: EstudioDescubrir; clases: ClaseProxima[] }

/**
 * Los estudios que cumplen los filtros, cada uno con las clases que los cumplen.
 * Primero los de su ciudad, luego los que tienen algo que reservar, luego los que tienen foto.
 */
export function filtrar(estudios: readonly EstudioDescubrir[], f: Filtros, ahora: Date = new Date()): Resultado[] {
  const hoy = diaEnEstudio(ahora);
  const dia = f.cuando === 'hoy' ? hoy : f.cuando === 'manana' ? masDias(hoy, 1) : null;
  const disciplinas = f.disciplinas ?? [];
  // Palabra a palabra y en cualquier orden: «indira pilates» encuentra a «Indira Herrero», que da clases de Pilates.
  const palabras = sinTildes(f.texto ?? '').split(/\s+/).filter(Boolean);
  const porClase = Boolean(dia || f.tarde);
  const ciudad = sinTildes(f.lugar?.nombre ?? '');
  const salida: Resultado[] = [];
  for (const estudio of estudios) {
    if (!estaEnLugar(estudio, f.lugar)) continue;
    const suyo = sinTildes(`${estudio.nombre} ${estudio.ciudad ?? ''}`);
    const delEstudio = palabras.every((p) => suyo.includes(p));
    const clases = estudio.clases.filter((c) => new Date(c.inicio) > ahora
      && (!dia || diaEnEstudio(c.inicio) === dia)
      && (!f.tarde || franjaLocalDe(c.inicio).hora >= 16)
      && (!disciplinas.length || (c.disciplina !== null && disciplinas.includes(c.disciplina)))
      && (delEstudio || palabras.every((p) => suyo.includes(p) || sinTildes(c.nombre).includes(p))));
    if (porClase && !clases.length) continue;
    // Sin filtro de día, un estudio que da esa disciplina sale aunque no tenga horario publicado.
    if (disciplinas.length && !clases.length && !disciplinas.some((d) => estudio.disciplinas.includes(d))) continue;
    if (!delEstudio && !clases.length) continue;
    salida.push({ estudio, clases });
  }
  // Los que pagan, por delante de todo lo demás (la ciudad ya la filtra `estaEnLugar`).
  const peso = (r: Resultado) => (r.estudio.recomendado ? 8 : 0) + (ciudad && sinTildes(r.estudio.ciudad ?? '') === ciudad ? 4 : 0) + (r.clases.length ? 2 : 0) + (r.estudio.foto ? 1 : 0);
  return salida.sort((a, b) => peso(b) - peso(a) || a.estudio.nombre.localeCompare(b.estudio.nombre, 'es'));
}

export interface ClaseFicha {
  id: string;
  inicio: string;
  fin: string;
  nombre: string;
  foto: string | null;
  nivel: string | null;
  descripcion: string | null;
  instructora: string | null;
  instructoraFoto: string | null;
  sala: string | null;
  aforo: number;
  libres: number;
  precio: number | null;
  abreEl: string | null;
}

/** Una publicación que su estudio ha sacado fuera. Sin autora, comentarios ni «me gusta». */
export interface Novedad {
  id: string;
  slug: string;
  estudio: string;
  icono: string;
  color: string | null;
  texto: string;
  imagen: string | null;
  fecha: string;
  evento: { fecha: string; lugar: string | null } | null;
}

/** «1 seguidor», «128 seguidores». */
export const textoSeguidores = (n: number): string => (n === 1 ? '1 seguidor' : `${n.toLocaleString('es-ES')} seguidores`);

export interface FichaEstudio {
  novedades?: Novedad[];
  estudio: {
    slug: string;
    nombre: string;
    direccion: string | null;
    descripcion: string | null;
    ciudad: string | null;
    color: string | null;
    icono?: string;
    foto: string | null;
    /** Cuántas cuentas lo siguen; `null` si no se ha podido contar. */
    seguidores?: number | null;
    /** Paga Tentare: «Recomendado» y más datos para buscadores (lib/seo/recomendados-jsonld.ts). */
    recomendado?: boolean;
    /** Sin entrar nadie del equipo en 21 días o más: la ficha se ve, pero no reserva (lib/publico/estudio-en-pausa.ts). */
    enPausa?: boolean;
  };
  clases: ClaseFicha[];
  /** Las que ofrece su página de reservas. */
  tarifas?: Tarifa[];
}
