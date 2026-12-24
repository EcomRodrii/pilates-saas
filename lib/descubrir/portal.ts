// El portal /estudios: qué disciplinas enseña y cómo busca. Sin `@/` para probarlo con `node --test`.
import { PROVINCIAS } from '../geo/provincias.ts';
import { lugarDe, sinTildes } from './modelo.ts';

export type CategoriaDirectorio = 'reformer' | 'mat' | 'yoga' | 'barre';

// Solo lo que dice el nombre de la clase: un estudio no sale en una disciplina por parecido
// (por eso no vale `familiaDeClase`, que mete «Estiramientos» o «Movilidad» en yoga para elegir foto).
export const CATEGORIAS: readonly { id: CategoriaDirectorio; nombre: string; busqueda: string; pista: RegExp }[] = [
  { id: 'reformer', nombre: 'Pilates Reformer', busqueda: 'pilates reformer', pista: /\breformer/ },
  { id: 'mat', nombre: 'Mat o suelo', busqueda: 'pilates mat o suelo', pista: /\bmat(\s?work)?\b|\bsuelo\b(?![\s-]+pelvic)|\bcolchoneta/ },
  { id: 'yoga', nombre: 'Yoga', busqueda: 'yoga', pista: /\byoga|\bvinyasa\b|\bhatha\b|\bashtanga\b|\byin\b/ },
  { id: 'barre', nombre: 'Barre', busqueda: 'barre', pista: /\bbarre\b/ },
];

export const nombreDeCategoria = (id: CategoriaDirectorio) => CATEGORIAS.find((c) => c.id === id)!.nombre;

export function categoriasDe(nombresDeClase: readonly string[]): CategoriaDirectorio[] {
  const nombres = nombresDeClase.map(sinTildes);
  return CATEGORIAS.filter((c) => nombres.some((n) => c.pista.test(n))).map((c) => c.id);
}

export interface EstudioPortal {
  nombre: string;
  ciudad: string | null;
  provincia: string | null;
  direccion: string | null;
  /** Nombres de sus clases con sesiones por delante: solo sirven para buscar. */
  clases: readonly string[];
  categorias: readonly CategoriaDirectorio[];
  /** No se han podido leer sus clases: no se sabe qué disciplinas da. */
  sinClasesLeidas?: boolean;
}

export interface FiltroDirectorio {
  donde: string;
  que: string;
  disciplina: CategoriaDirectorio | null;
  /** La disciplina tal como se escribió en «Qué»: también encuentra a quien la lleva en el nombre. */
  escrita?: string;
}

// Sin esto, «pilates mat» encontraría «Pilates Maternidad» y «mat», «Clase matinal».
const ESCRITAS: Record<CategoriaDirectorio, readonly string[]> = {
  reformer: ['reformer', 'pilates reformer'],
  mat: ['mat', 'suelo', 'mat o suelo', 'pilates mat', 'pilates suelo', 'pilates en suelo', 'pilates mat o suelo'],
  yoga: ['yoga'],
  barre: ['barre'],
};

type Consulta = Record<string, string | string[] | undefined>;

const palabras = (t: string) => sinTildes(t).split(/[^a-z0-9]+/).filter(Boolean);

export function leerFiltro(consulta: Consulta): FiltroDirectorio {
  const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v ?? '').trim().slice(0, 60);
  const pedida = uno(consulta.disciplina);
  const que = uno(consulta.que);
  // El campo «Qué» llega con el nombre de la disciplina elegida: es esa disciplina, no un texto libre.
  const escrita = CATEGORIAS.find((c) => ESCRITAS[c.id].includes(palabras(que).join(' ')))?.id;
  return {
    donde: uno(consulta.donde),
    que: escrita ? '' : que,
    disciplina: escrita ?? CATEGORIAS.find((c) => c.id === pedida)?.id ?? null,
    ...(escrita && { escrita: que }),
  };
}

export const hayFiltro = (f: FiltroDirectorio) => Boolean(f.donde || f.que || f.disciplina);

/** Cada palabra buscada empieza alguna palabra del texto. */
const contiene = (texto: string, buscado: string) => {
  const suyas = palabras(texto);
  return palabras(buscado).every((p) => suyas.some((s) => s.startsWith(p)));
};
const provinciaDe = (e: { provincia: string | null }) => (e.provincia ? PROVINCIAS[e.provincia]?.nombre ?? '' : '');

/** Mantiene el orden de entrada (los recomendados ya vienen delante). */
export function filtrarDirectorio<T extends EstudioPortal>(estudios: readonly T[], f: FiltroDirectorio): T[] {
  // «bilbao» o «Vizcaya» valen como provincia aunque el estudio ponga otra ciudad de ella.
  const provincia = f.donde ? lugarDe(null, f.donde).provincia : null;
  return estudios.filter((e) => {
    if (f.disciplina && !e.categorias.includes(f.disciplina)) {
      const enSuNombre = f.escrita && palabras(f.escrita).every((p) => palabras(e.nombre).includes(p));
      if (!enSuNombre) return false;
    }
    if (f.donde) {
      // Si lo escrito es una provincia manda la provincia: «Palma» no es «Las Palmas».
      const esta = provincia && e.provincia
        ? e.provincia === provincia
        : contiene(`${e.ciudad ?? ''} ${e.direccion ?? ''} ${provinciaDe(e)}`, f.donde);
      if (!esta) return false;
    }
    const disciplinas = CATEGORIAS.filter((c) => e.categorias.includes(c.id)).map((c) => c.busqueda);
    return contiene([e.nombre, e.ciudad, ...e.clases, ...disciplinas].join(' '), f.que);
  });
}

/** El título de los resultados, solo con nombres nuestros: lo que escribe quien busca no se repite en la página. */
export function tituloResultados(f: FiltroDirectorio): string {
  const provincia = f.donde ? lugarDe(null, f.donde).provincia : null;
  const que = f.disciplina ? `Estudios de ${nombreDeCategoria(f.disciplina)}` : 'Estudios';
  return provincia ? `${que} en ${PROVINCIAS[provincia].nombre}` : que;
}

/** Solo las disciplinas que da algún estudio, en el orden de siempre. */
export function disciplinasQueSeDan(estudios: readonly Pick<EstudioPortal, 'categorias'>[]) {
  return CATEGORIAS.filter((c) => estudios.some((e) => e.categorias.includes(c.id))).map(({ id, nombre }) => ({ id, nombre }));
}
