// ───────────────────────────────────────────────────────────
// Métricas de adopción para /interno — agregación pura (sin red ni Supabase).
//
// Entrada: una fila por estudio del alta nueva (`senales_recuperacion()`) y los eventos agregados
// (`adopcion_eventos()`). Reglas: un dato que falta es `null` («—»), nunca 0; los porcentajes con denominador 0
// son `null`. La madurez y los bloqueos son los del motor (una sola definición).
// ───────────────────────────────────────────────────────────

import { MADUREZ, detectarBloqueo, madurez, type Madurez, type SenalesEstudio, type TipoBloqueo } from './motor.ts';

export interface FilaEstudio {
  studioId: string;
  nombre: string;
  altaEn: string;
  senales: SenalesEstudio;
}

export interface EventoAgregado { tipo: string; clave: string; eventos: number; estudios: number; personas: number }

const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 100) : null);

/** Las funciones que se miden con datos reales del estudio, en el orden del camino. */
export const FUNCIONES_MEDIDAS: readonly { id: string; etiqueta: string; usa: (s: SenalesEstudio) => boolean }[] = [
  { id: 'salas', etiqueta: 'Sala creada', usa: s => s.salas },
  { id: 'instructoras', etiqueta: 'Instructora añadida', usa: s => s.instructoras },
  { id: 'tipos', etiqueta: 'Tipo de clase creado', usa: s => s.tipos },
  { id: 'clases', etiqueta: 'Clase programada', usa: s => s.clasesProgramadas },
  { id: 'tarifas', etiqueta: 'Paquete con precio', usa: s => s.tarifas },
  { id: 'clientas', etiqueta: 'Clientas dadas de alta', usa: s => s.clientas },
  { id: 'marca', etiqueta: 'App con su marca', usa: s => s.marcaPersonalizada },
  { id: 'enlace', etiqueta: 'Enlace compartido', usa: s => s.enlaceCompartido === true },
  { id: 'reservas', etiqueta: 'Primera reserva', usa: s => (s.reservasTotal ?? 0) > 0 },
];

export interface ResumenAdopcion {
  total: number;
  madurez: Record<Madurez, number>;
  /** Cuántos estudios están en cada situación que pide el fundador; con la lista corta para mirarlos. */
  situaciones: {
    sinTerminarConfiguracion: number;
    sinPrimeraClase: number;
    sinReservas: number;
    dejaronDeUsar: number;
    /** `null` en el recuento: no se sabe (sin dato de actividad). */
    sinDatoDeActividad: number;
  };
  atascados: { studioId: string; nombre: string; tipo: TipoBloqueo; horas: number | null }[];
  funciones: { id: string; etiqueta: string; estudios: number; pct: number | null }[];
  masUsada: string | null;
  menosUsada: string | null;
  friccion: { tipo: TipoBloqueo; estudios: number }[];
  cohortes: { semana: string; altas: number; conClase: number; conReserva: number; pctClase: number | null; pctReserva: number | null }[];
  recomendaciones: { clave: string; mostradas: number; descartadas: number; aplazadas: number; pctDescartadas: number | null }[];
  ayudas: { clave: string; vistas: number; cerradas: number }[];
}

/** Lunes de la semana (AAAA-MM-DD) de un instante ISO, en UTC (suficiente para agrupar cohortes). */
export function lunesDe(iso: string): string {
  const d = new Date(iso);
  const dia = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dia);
  return d.toISOString().slice(0, 10);
}

export function resumirAdopcion(estudios: readonly FilaEstudio[], eventos: readonly EventoAgregado[], semanas = 8): ResumenAdopcion {
  const total = estudios.length;
  const mad = Object.fromEntries(MADUREZ.map(m => [m, 0])) as Record<Madurez, number>;
  const sit = { sinTerminarConfiguracion: 0, sinPrimeraClase: 0, sinReservas: 0, dejaronDeUsar: 0, sinDatoDeActividad: 0 };
  const atascados: ResumenAdopcion['atascados'] = [];
  const friccion = new Map<TipoBloqueo, number>();

  for (const e of estudios) {
    const s = e.senales;
    const m = madurez(s);
    mad[m.madurez]++;
    if (m.madurez === 'registrado' || m.madurez === 'en_configuracion') sit.sinTerminarConfiguracion++;
    if (s.salas && s.instructoras && s.tipos && !s.clasesProgramadas) sit.sinPrimeraClase++;
    if (s.clasesProgramadas && s.reservasTotal === 0) sit.sinReservas++;
    if (m.riesgo === true) sit.dejaronDeUsar++;
    if (m.riesgo === null) sit.sinDatoDeActividad++;
    // La fricción es dónde SE QUEDAN: la tarea pendiente, haya pasado o no el plazo de las 24 h.
    const pendiente = detectarBloqueo(s, { sinInactividad: true });
    if (pendiente) friccion.set(pendiente.tipo, (friccion.get(pendiente.tipo) ?? 0) + 1);
    const b = detectarBloqueo(s);
    if (b) atascados.push({ studioId: e.studioId, nombre: e.nombre, tipo: b.tipo, horas: b.horasSinActividad });
  }

  const funciones = FUNCIONES_MEDIDAS.map(f => {
    const n = estudios.filter(e => f.usa(e.senales)).length;
    return { id: f.id, etiqueta: f.etiqueta, estudios: n, pct: pct(n, total) };
  });
  const ordenadas = [...funciones].sort((a, b) => b.estudios - a.estudios);

  const lunes = new Map<string, { altas: number; conClase: number; conReserva: number }>();
  for (const e of estudios) {
    const k = lunesDe(e.altaEn);
    const c = lunes.get(k) ?? { altas: 0, conClase: 0, conReserva: 0 };
    c.altas++;
    if (e.senales.clasesProgramadas) c.conClase++;
    if ((e.senales.reservasTotal ?? 0) > 0) c.conReserva++;
    lunes.set(k, c);
  }
  const cohortes = [...lunes.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, semanas).reverse()
    .map(([semana, c]) => ({ semana, ...c, pctClase: pct(c.conClase, c.altas), pctReserva: pct(c.conReserva, c.altas) }));

  const recs = new Map<string, { mostradas: number; descartadas: number; aplazadas: number }>();
  const ays = new Map<string, { vistas: number; cerradas: number }>();
  for (const ev of eventos) {
    if (ev.tipo.startsWith('recomendacion_')) {
      const r = recs.get(ev.clave) ?? { mostradas: 0, descartadas: 0, aplazadas: 0 };
      if (ev.tipo === 'recomendacion_mostrada') r.mostradas += ev.estudios;
      if (ev.tipo === 'recomendacion_descartada') r.descartadas += ev.estudios;
      if (ev.tipo === 'recomendacion_aplazada') r.aplazadas += ev.estudios;
      recs.set(ev.clave, r);
    } else if (ev.tipo === 'ayuda_vista' || ev.tipo === 'ayuda_cerrada') {
      const a = ays.get(ev.clave) ?? { vistas: 0, cerradas: 0 };
      if (ev.tipo === 'ayuda_vista') a.vistas += ev.estudios; else a.cerradas += ev.estudios;
      ays.set(ev.clave, a);
    }
  }

  return {
    total, madurez: mad, situaciones: sit,
    atascados: atascados.sort((a, b) => (b.horas ?? 0) - (a.horas ?? 0)).slice(0, 50),
    funciones, masUsada: total ? ordenadas[0].etiqueta : null, menosUsada: total ? ordenadas[ordenadas.length - 1].etiqueta : null,
    friccion: [...friccion.entries()].map(([tipo, estudios]) => ({ tipo, estudios })).sort((a, b) => b.estudios - a.estudios),
    cohortes,
    recomendaciones: [...recs.entries()].map(([clave, r]) => ({ clave, ...r, pctDescartadas: pct(r.descartadas, r.mostradas) })).sort((a, b) => b.mostradas - a.mostradas),
    ayudas: [...ays.entries()].map(([clave, a]) => ({ clave, ...a })).sort((a, b) => b.vistas - a.vistas),
  };
}
