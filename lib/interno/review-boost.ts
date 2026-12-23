// Embudo de las reseñas de Tentare para /interno. Cálculo puro: recibe filas y dice lo que hay que enseñar.
//
// ⚠️ Cuatro cosas que NO se mezclan: a quién se ha invitado, quién ha abierto un sitio (clic), lo publicado (solo lo
// que alguien ha visto en la plataforma, con su enlace) y las opiniones privadas. Un clic nunca suma en «publicadas».
import { estadoEmbudo, type EstadoEmbudo, type FilaInvitacion } from '../growth/invitacion-resena.ts';
import { PLATAFORMAS_RESENA, type IdPlataformaResena } from '../growth/resenas-plataformas.ts';

export interface FilaRecuento { plataforma: string; total: number; nota: number | null; evidencia_url: string; comprobado_en: string }

export interface ResumenPlataforma {
  id: IdPlataformaResena;
  nombre: string;
  activa: boolean;
  diagnostico: string;
  /** Se puede apuntar un recuento (hay una web donde comprobarlo). */
  admiteRecuento: boolean;
  clicsInvitacion: number;
  clicsAyuda: number;
  /** Último recuento visto en la plataforma. `null` = nadie lo ha comprobado, que no es lo mismo que cero. */
  publicadas: { total: number; nota: number | null; evidenciaUrl: string; comprobadoEn: string; desdeElPrimero: number | null } | null;
}

export interface ResumenResenas {
  elegibles: number;
  mostradas: number;
  recordatorios: number;
  clicsInvitacion: number;
  estados: Record<EstadoEmbudo, number>;
  plataformas: ResumenPlataforma[];
  opinionPrivada: { total: number; bajas: number; altas: number };
  descuentosAntiguos: { concedidos: number; canjeados: number };
}

/**
 * Fuera las demos y el equipo de Tentare, también al LEER: un estudio que se marca como demo después de invitarlo
 * deja de contar. Sin titular ni estudio (se borraron) la fila sí cuenta: fue una invitación de verdad.
 */
export function soloTitularesReales<T extends { titular_id: string | null; studio_id: string | null }>(
  filas: T[], demos: Iterable<string>, equipo: Iterable<string | null>,
): T[] {
  const esDemo = new Set(demos);
  const delEquipo = new Set(equipo);
  return filas.filter(f => !(f.studio_id && esDemo.has(f.studio_id)) && !(f.titular_id && delEquipo.has(f.titular_id)));
}

export function resumirResenas(datos: {
  invitaciones: FilaInvitacion[];
  recuentos: FilaRecuento[];
  opiniones: { rating: number }[];
  descuentos: { canjeada_en: string | null }[];
}, ahora: Date = new Date()): ResumenResenas {
  const invitadas = datos.invitaciones.filter(f => f.elegible_en);
  const estados: Record<EstadoEmbudo, number> = {
    POR_MOSTRAR: 0, A_LA_VISTA: 0, ESPERA_RECORDATORIO: 0, CLIC: 0, BAJA: 0, RECHAZADA: 0, IGNORADA: 0,
  };
  for (const f of invitadas) estados[estadoEmbudo(f, ahora)]++;
  const clics = (id: string, origen: string) =>
    datos.invitaciones.filter(f => f.clic_plataforma === id && f.clic_origen === origen).length;

  return {
    elegibles: invitadas.length,
    mostradas: invitadas.filter(f => f.mostrada_en).length,
    recordatorios: invitadas.filter(f => f.recordatorio_en).length,
    clicsInvitacion: invitadas.filter(f => f.clic_origen === 'invitacion').length,
    estados,
    plataformas: PLATAFORMAS_RESENA.map(p => {
      // Uno por día, el último: apuntar otro el mismo día corrige una errata.
      const suyos = [...new Map(datos.recuentos.filter(r => r.plataforma === p.id)
        .sort((a, b) => a.comprobado_en.localeCompare(b.comprobado_en))
        .map(r => [r.comprobado_en.slice(0, 10), r])).values()];
      const ultimo = suyos.at(-1);
      return {
        id: p.id, nombre: p.nombre, activa: p.estado === 'activo', diagnostico: p.diagnostico,
        admiteRecuento: p.dominios.length > 0,
        clicsInvitacion: clics(p.id, 'invitacion'),
        clicsAyuda: clics(p.id, 'ayuda'),
        publicadas: ultimo ? {
          total: ultimo.total, nota: ultimo.nota, evidenciaUrl: ultimo.evidencia_url, comprobadoEn: ultimo.comprobado_en,
          desdeElPrimero: suyos.length > 1 ? ultimo.total - suyos[0].total : null,
        } : null,
      };
    }),
    opinionPrivada: {
      total: datos.opiniones.length,
      bajas: datos.opiniones.filter(o => o.rating <= 3).length,
      altas: datos.opiniones.filter(o => o.rating >= 4).length,
    },
    descuentosAntiguos: {
      concedidos: datos.descuentos.length,
      canjeados: datos.descuentos.filter(d => d.canjeada_en).length,
    },
  };
}

/** Lo que se teclea en /interno, validado. Devuelve el recuento o el motivo por el que no vale. */
export function leerRecuento(cuerpo: unknown, enlaceDeEvidencia: (id: string, url: string) => string | null):
  { plataforma: string; total: number; nota: number | null; evidencia_url: string } | { error: string } {
  const c = (cuerpo ?? {}) as Record<string, unknown>;
  const p = PLATAFORMAS_RESENA.find(x => x.id === c.plataforma && x.dominios.length);
  if (!p) return { error: 'Elige una plataforma.' };
  if (typeof c.total !== 'number' || !Number.isInteger(c.total) || c.total < 0 || c.total > 100_000) {
    return { error: 'Falta cuántas reseñas se ven publicadas.' };
  }
  const nota = c.nota ?? null;
  if (nota !== null && (typeof nota !== 'number' || !(nota >= 0 && nota <= 5))) return { error: 'La nota va de 0 a 5.' };
  const url = typeof c.evidenciaUrl === 'string' ? enlaceDeEvidencia(p.id, c.evidenciaUrl.trim()) : null;
  if (!url) return { error: `Pega el enlace de la ficha de Tentare en ${p.nombre}, donde se ven publicadas.` };
  return { plataforma: p.id, total: c.total, nota: nota === null ? null : Math.round((nota as number) * 10) / 10, evidencia_url: url };
}
