// Soltar las reservas de una clase fija que se pausa, se quita o cambia de clase. Qué se suelta lo decide
// `reservasARetirarDePlaza` (lógica pura); aquí se lee y se aplica. Solo imports relativos: así la prueba
// `supabase/tests/rls-plaza-fija-baja-sin-tipo.test.ts` la ejecuta contra una base real con `node --test`.

import type { SupabaseClient } from '@supabase/supabase-js';
import { franjaConVariasActividades, reservasARetirarDePlaza } from '../plazas-fijas-retirada.ts';
import { esReservaPlazaFija } from '../reservas/plaza-fija-id.ts';

/** Lo que ha pasado con sus reservas. `sinAtribuir`/`sinComprobar`: la retirada no ha sido completa y hay que decirlo. */
export type Retirada = { canceladas: string[]; mantenidas: string[]; fallidas: number; sinAtribuir?: number; sinComprobar?: boolean };

export interface PuertasRetirada {
  /** Devuelve las horas de cancelación de cada tipo de clase ('' = sin tipo). */
  ventanas(tipos: string[]): Promise<(tipo: string) => number>;
  /** Cancela una reserva por el camino de siempre. Devuelve el error, o `null`. */
  cancelar(reservaId: string): Promise<string | null>;
  error(mensaje: string, extra: Record<string, string>): void;
}

type Plaza = Parameters<typeof reservasARetirarDePlaza>[0];
type Reserva = Parameters<typeof reservasARetirarDePlaza>[2][number];
type Rango = Parameters<typeof reservasARetirarDePlaza>[5];

export async function retirarReservasDePlaza(
  admin: SupabaseClient, studioId: string, plaza: Plaza, puertas: PuertasRetirada, rango?: Rango,
): Promise<Retirada> {
  const noComprobado = (mensaje: string): Retirada => {
    puertas.error(mensaje, { plazaId: plaza.id });
    return { canceladas: [], mantenidas: [], fallidas: 0, sinComprobar: true };
  };
  const ahoraMs = Date.now();
  // Se parte de SUS reservas activas (pocas), no de las sesiones futuras de la
  // sala (pueden ser cientos con una serie larga).
  const { data: resRows, error: errReservas } = await admin
    .from('reservas').select('id, sesion_id, socio_id, estado')
    .eq('studio_id', studioId).eq('socio_id', plaza.socioId).in('estado', ['CONFIRMADA', 'LISTA_ESPERA']);
  if (errReservas) return noComprobado(errReservas.message);
  const reservas = (resRows ?? []).map(r => ({
    id: r.id as string, sesionId: r.sesion_id as string, socioId: r.socio_id as string, estado: r.estado,
  })) as Reserva[];
  if (reservas.length === 0) return { canceladas: [], mantenidas: [], fallidas: 0 };

  const { data: sesRows, error: errSesiones } = await admin
    .from('sesiones').select('id, sala_id, tipo_clase_id, inicio, cancelada')
    .eq('studio_id', studioId).in('id', [...new Set(reservas.map(r => r.sesionId))])
    .gt('inicio', new Date(ahoraMs).toISOString());
  if (errSesiones) return noComprobado(errSesiones.message);
  // `tipoClaseId` '' = clase sin tipo: `SesionSlot` lo tipa como string, y tanto
  // el emparejamiento como `resolverVentanaCancelacion` lo tratan como «sin tipo».
  const sesiones = (sesRows ?? []).map(s => ({
    id: s.id as string, salaId: s.sala_id as string, tipoClaseId: (s.tipo_clase_id as string | null) ?? '',
    inicio: s.inicio as string, cancelada: (s.cancelada as boolean | null) ?? false,
  }));

  const ventanaDe = await puertas.ventanas([...new Set(sesiones.map(s => s.tipoClaseId))]);
  const tipoDeSesion = new Map(sesiones.map(s => [s.id, s.tipoClaseId]));
  let { retirar, mantener } = reservasARetirarDePlaza(
    plaza, sesiones, reservas, ahoraMs,
    sesionId => ventanaDe(tipoDeSesion.get(sesionId) ?? ''),
    rango,
  );
  // Coincidir en horario no basta, tenga o no tipo el grupo: solo se suelta lo que creó la clase fija (`res-pf-`). Y sin tipo,
  // con varias actividades en su hueco, ni eso. Lo demás se conserva y se cuenta.
  let franja: 'UNA' | 'VARIAS' | 'FALLO' = 'UNA';
  if (!plaza.tipoClaseId && retirar.length + mantener.length > 0) {
    franja = await actividadesDeLaFranja(admin, studioId, plaza, puertas);
    if (franja === 'FALLO') return { canceladas: [], mantenidas: [], fallidas: 0, sinComprobar: true };
  }
  const propia = (id: string) => franja === 'UNA' && esReservaPlazaFija(id);
  const total = retirar.length + mantener.length;
  retirar = retirar.filter(propia);
  mantener = mantener.filter(propia);
  const sinAtribuir = total - retirar.length - mantener.length || undefined;

  const canceladas: string[] = [];
  let fallidas = 0;
  // En serie a propósito: cada una puede promocionar la lista de espera de su
  // clase y avisar a quien entra, y son pocas (su horario en ~6 semanas).
  for (const reservaId of retirar) {
    const error = await puertas.cancelar(reservaId);
    if (error) {
      fallidas++;
      puertas.error(error, { reservaId });
    } else {
      canceladas.push(reservaId);
    }
  }
  return { canceladas, mantenidas: mantener, fallidas, sinAtribuir };
}

// ¿En el hueco de una clase fija sin tipo ha habido más de una actividad desde que la tiene? Un fallo de lectura se dice
// aparte: no saberlo no autoriza a cancelar. Paginado porque una sala con series largas pasa de las 1000 filas.
async function actividadesDeLaFranja(admin: SupabaseClient, studioId: string, plaza: Plaza, puertas: PuertasRetirada): Promise<'UNA' | 'VARIAS' | 'FALLO'> {
  const filas: Parameters<typeof franjaConVariasActividades>[1][number][] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await admin.from('sesiones').select('sala_id, tipo_clase_id, inicio, cancelada')
      .eq('studio_id', studioId).eq('sala_id', plaza.salaId).gte('inicio', `${plaza.vigenciaDesde}T00:00:00Z`)
      .order('inicio').order('id').range(desde, desde + 999);
    if (error) {
      puertas.error(error.message, { plazaId: plaza.id });
      return 'FALLO';
    }
    for (const s of data ?? []) {
      filas.push({ salaId: s.sala_id as string, tipoClaseId: (s.tipo_clase_id as string | null) ?? '', inicio: s.inicio as string, cancelada: s.cancelada as boolean | null });
    }
    if ((data ?? []).length < 1000) return franjaConVariasActividades(plaza, filas) ? 'VARIAS' : 'UNA';
  }
}
