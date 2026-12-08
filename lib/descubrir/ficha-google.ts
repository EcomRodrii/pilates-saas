// La ficha pública de un estudio (/estudios/<slug>), la que leen Google y las IAs. Solo frases que salen de sus datos:
// lo que el estudio no ha puesto no se escribe ni se supone.
import { diaEnEstudio } from '../calendario-hora-estudio.ts';
import { formatEuro, franjaLocalDe } from '../utils.ts';

export interface ClaseHorario { inicio: string; nombre: string }
export interface DiaHorario { dia: string; etiqueta: string; clases: { hora: string; nombre: string }[] }

const FORMATO_DIA = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Las clases de los próximos días, agrupadas por día en hora del estudio. */
export function horarioPorDias(clases: readonly ClaseHorario[], dias = 7): DiaHorario[] {
  const por = new Map<string, DiaHorario>();
  for (const c of [...clases].sort((a, b) => a.inicio.localeCompare(b.inicio))) {
    const dia = diaEnEstudio(c.inicio);
    let d = por.get(dia);
    if (!d) {
      if (por.size >= dias) break;
      const texto = FORMATO_DIA.format(new Date(`${dia}T12:00:00Z`)).replace(',', '');
      d = { dia, etiqueta: texto.charAt(0).toUpperCase() + texto.slice(1), clases: [] };
      por.set(dia, d);
    }
    const { hora, minuto } = franjaLocalDe(c.inicio);
    const h = `${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`;
    if (!d.clases.some((x) => x.hora === h && x.nombre === c.nombre)) d.clases.push({ hora: h, nombre: c.nombre });
  }
  return [...por.values()];
}

export interface PlanPublico {
  nombre: string; precio: number; tipo: string; sesiones?: number | null; activo?: boolean; esPrueba?: boolean;
}
export interface Tarifa { nombre: string; precio: string; detalle: string | null; importe: number }

/** Las mismas tarifas que ofrece su página de reservas: activas, con precio y sin la de prueba. */
export function tarifasPublicas(planes: readonly PlanPublico[]): Tarifa[] {
  return planes
    .filter((p) => p.activo && p.precio > 0 && p.esPrueba !== true)
    .sort((a, b) => a.precio - b.precio)
    .map((p) => ({
      nombre: p.nombre,
      precio: p.tipo === 'MENSUAL' ? `${formatEuro(p.precio)} al mes` : formatEuro(p.precio),
      detalle: p.tipo === 'BONO' && p.sesiones ? `${p.sesiones} ${p.sesiones === 1 ? 'clase' : 'clases'}` : null,
      importe: p.precio,
    }));
}

const enLista = (xs: readonly string[]) => xs.join(', ').replace(/, ([^,]*)$/, ' y $1');

export interface DatosFicha {
  nombre: string;
  direccion: string | null;
  ciudad: string | null;
  telefono: string | null;
  clases: readonly string[];
  tarifas: readonly Tarifa[];
}

/** «Calle Mayor 3, Polinyà», sin repetir la ciudad si la dirección ya la dice. */
export function dondeEsta(d: Pick<DatosFicha, 'direccion' | 'ciudad'>): string | null {
  const direccion = d.direccion?.trim().replace(/[.,]+$/, '') || null;
  const ciudad = d.ciudad?.trim() || null;
  if (!direccion) return ciudad;
  return ciudad && !direccion.toLowerCase().includes(ciudad.toLowerCase()) ? `${direccion}, ${ciudad}` : direccion;
}

export function tituloFicha(d: Pick<DatosFicha, 'nombre' | 'ciudad'>): string {
  return `${d.nombre}${d.ciudad ? ` en ${d.ciudad}` : ''}: horario, precios y reservas`;
}

/** Lo que mejora su ficha pública. No impide tenerla: son los datos que la hacen distinta de las demás. */
export function mejorasDeFicha(e: { descripcion?: string | null; foto?: string | null; telefono?: string | null }): string[] {
  return [
    !e.descripcion?.trim() && 'tu presentación',
    !e.foto?.trim() && 'una portada',
    !e.telefono?.trim() && 'tu teléfono',
  ].filter((x): x is string => x !== false && x !== null && x !== undefined);
}

/** La presentación cuando el estudio no ha escrito la suya. */
export function resumenFicha(d: DatosFicha): string {
  const donde = dondeEsta(d);
  return [
    donde ? `${d.nombre} está en ${donde}.` : `${d.nombre}.`,
    d.clases.length ? `Ofrece ${enLista(d.clases.slice(0, 4))}.` : '',
    'Consulta el horario y reserva tu clase online.',
  ].filter(Boolean).join(' ');
}

export function preguntasFicha(d: DatosFicha): { q: string; a: string }[] {
  const donde = dondeEsta(d);
  const preguntas: { q: string; a: string }[] = [];
  if (donde) preguntas.push({ q: `¿Dónde está ${d.nombre}?`, a: `${d.nombre} está en ${donde}.` });
  if (d.clases.length) preguntas.push({ q: `¿Qué clases hay en ${d.nombre}?`, a: `En ${d.nombre} hay ${enLista(d.clases)}.` });
  if (d.tarifas.length) {
    const lista = d.tarifas.slice(0, 6).map((t) => `${t.nombre}: ${t.precio}${t.detalle ? ` (${t.detalle})` : ''}`);
    preguntas.push({ q: `¿Cuánto cuestan las clases en ${d.nombre}?`, a: `Estas son sus tarifas. ${lista.join('. ')}.` });
  }
  preguntas.push({
    q: `¿Cómo reservo una clase en ${d.nombre}?`,
    a: 'Online: pulsa «Reservar clase», elige el día y la hora y confirma tu plaza desde el móvil o el ordenador.',
  });
  if (d.telefono) preguntas.push({ q: `¿Cuál es el teléfono de ${d.nombre}?`, a: `El teléfono de ${d.nombre} es ${d.telefono}.` });
  return preguntas;
}
