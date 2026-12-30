// Lo que se puede mandar a la IA sobre UNA persona: lo que consta de su ID, no lo
// que venga escrito en la petición (podría ser de otra). `null` = no se manda nada.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { RecomendacionInput } from '../ai/recomendacion-prompt.ts';

export type InputPersonal = Extract<RecomendacionInput, { tipo: 'REACTIVACION' | 'CROSS_SELL' }>;

const DIA = 86_400_000;

/** La última clase a la que vino; `null` si no consta o no se puede leer. Recorre todas sus reservas. */
async function ultimaAsistencia(admin: SupabaseClient, studioId: string, socioId: string, ahora: Date): Promise<string | null> {
  let ultimo: string | null = null;
  const TROZO = 200;
  for (let desde = 0; ; desde += TROZO) {
    const reservas = await admin.from('reservas').select('sesion_id')
      .eq('studio_id', studioId).eq('socio_id', socioId).eq('estado', 'ASISTIDA').order('id').range(desde, desde + TROZO - 1);
    if (reservas.error) return null;
    const ids = ((reservas.data ?? []) as { sesion_id: string }[]).map(r => r.sesion_id);
    if (ids.length) {
      const sesion = await admin.from('sesiones').select('inicio').eq('studio_id', studioId).in('id', ids)
        .lte('inicio', ahora.toISOString()).order('inicio', { ascending: false }).limit(1);
      if (sesion.error) return null;
      const inicio = (sesion.data as { inicio: string }[] | null)?.[0]?.inicio;
      if (inicio && (!ultimo || Date.parse(inicio) > Date.parse(ultimo))) ultimo = inicio;
    }
    if (ids.length < TROZO) return ultimo;
  }
}

export async function datosLigadosAlId(
  admin: SupabaseClient, studioId: string, socioId: string, pedido: Record<string, unknown>, ahora: Date = new Date(),
): Promise<InputPersonal | null> {
  const socio = await admin.from('socios').select('nombre').eq('id', socioId).eq('studio_id', studioId).maybeSingle();
  const nombre = (socio.data as { nombre?: string | null } | null)?.nombre;
  if (socio.error || !nombre) return null;

  if (pedido.tipo === 'REACTIVACION') {
    // El descuento lo decide el estudio; es el único dato que se toma de la petición.
    const pct = pedido.descuentoPct;
    if (typeof pct !== 'number' || !Number.isInteger(pct) || pct < 1 || pct > 100) return null;
    const inicio = await ultimaAsistencia(admin, studioId, socioId, ahora);
    if (!inicio) return null;
    return { tipo: 'REACTIVACION', nombre, diasSinVenir: Math.floor((ahora.getTime() - new Date(inicio).getTime()) / DIA), descuentoPct: pct };
  }

  if (pedido.tipo !== 'CROSS_SELL') return null;
  const [suyas, planes] = await Promise.all([
    admin.from('suscripciones').select('plan_id').eq('studio_id', studioId).eq('socio_id', socioId).eq('estado', 'ACTIVA'),
    admin.from('planes_tarifa').select('id, nombre, precio').eq('studio_id', studioId),
  ]);
  if (suyas.error || planes.error) return null;
  const catalogo = (planes.data ?? []) as { id: string; nombre: string; precio: number }[];
  const idsSuyos = new Set(((suyas.data ?? []) as { plan_id: string }[]).map(s => s.plan_id));
  const actual = catalogo.find(p => idsSuyos.has(p.id) && p.nombre === pedido.planActual);
  const sugerido = catalogo.find(p => p.nombre === pedido.planSugerido);
  if (!actual || !sugerido) return null;
  return { tipo: 'CROSS_SELL', nombre, planActual: actual.nombre, planSugerido: sugerido.nombre, precioSugerido: Number(sugerido.precio) };
}

export type InputActividad = Extract<RecomendacionInput, { tipo: 'CLASE_LLENA' }>;

const DIAS_SEMANA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** El aviso de clase llena no habla de nadie: solo una actividad del catálogo, un día, una hora y un número. */
export async function datosDeActividad(
  admin: SupabaseClient, studioId: string, pedido: Record<string, unknown>,
): Promise<InputActividad | null> {
  const { tipoClase, diaSemana, hora, semanas } = pedido;
  const dia = typeof diaSemana === 'string' ? DIAS_SEMANA.find(d => d === diaSemana.trim().toLowerCase()) : undefined;
  if (!dia || typeof hora !== 'string' || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(hora)) return null;
  if (typeof semanas !== 'number' || !Number.isInteger(semanas) || semanas < 1 || semanas > 104) return null;
  if (typeof tipoClase !== 'string') return null;
  const { data, error } = await admin.from('tipos_clase').select('nombre').eq('studio_id', studioId).eq('nombre', tipoClase).limit(1);
  const nombre = (data as { nombre: string }[] | null)?.[0]?.nombre;
  if (error || !nombre) return null;
  return { tipo: 'CLASE_LLENA', tipoClase: nombre, diaSemana: dia, hora, semanas };
}

/** La misma recomendación escrita aquí, sin mandar nada fuera. */
export const textoClaseLlena = (d: InputActividad): string =>
  `${d.tipoClase} de los ${d.diaSemana.endsWith('s') ? d.diaSemana : `${d.diaSemana}s`} a las ${d.hora} lleva ${d.semanas} semana${d.semanas === 1 ? '' : 's'} casi llena. Valora abrir otra sesión en ese horario.`;
