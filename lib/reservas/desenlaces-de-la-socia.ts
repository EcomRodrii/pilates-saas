/**
 * Lo que la clienta lee en su cuenta sobre SUS reservas canceladas: la misma regla que el historial del panel
 * (`desenlace-cancelacion.ts`), leyendo sus filas. Solo lectura.
 *
 * Se llama con la identidad ya resuelta en el servidor (`fetchPublicStudioData`) y con el cliente de servicio: por eso
 * cada consulta va acotada a su estudio y a ella. Si algo no se puede leer, no se dice nada.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { COLUMNAS_DESENLACE, desenlaceDeCancelacion, type ReservaCancelada } from './desenlace-cancelacion.ts';

type Fila = ReservaCancelada & { id: string; sesion_id: string; sesiones: { cancelada: boolean | null } | null };
type Hermana = { id: string; sesion_id: string; estado: string; gasta_clase_cuota: boolean | null };

/** Las canceladas que la app puede llegar a enseñar caben de sobra; el tope evita una URL sin fin. */
const MAXIMO = 100;

export async function desenlacesDeSusCanceladas(admin: SupabaseClient, p: {
  studioId: string;
  socioId: string;
  reservaIds: string[];
  /** Reservas suyas en las que sigue gastada una recuperación. */
  conRecuperacionSinDevolver: ReadonlySet<string>;
}): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = p.reservaIds.slice(0, MAXIMO);
  if (ids.length === 0) return out;
  const [reservas, eventos] = await Promise.all([
    admin.from('reservas').select(`${COLUMNAS_DESENLACE}, sesion_id`).eq('studio_id', p.studioId).eq('socio_id', p.socioId).in('id', ids),
    admin.from('reservas_eventos').select('reserva_id, antes').eq('studio_id', p.studioId).eq('socio_id', p.socioId)
      .eq('operacion', 'UPDATE').eq('despues->>estado', 'CANCELADA').in('reserva_id', ids).order('id', { ascending: false }),
  ]);
  if (reservas.error || eventos.error) return out;

  // Del más nuevo al más antiguo: manda la última cancelación de cada reserva.
  const tenia = new Map<string, boolean | null>();
  for (const e of (eventos.data ?? []) as { reserva_id: string; antes: { estado?: unknown } | null }[]) {
    const antes = e.antes?.estado;
    // Un cambio de sitio sobre una fila ya cancelada no es la cancelación.
    if (tenia.has(e.reserva_id) || antes === 'CANCELADA') continue;
    tenia.set(e.reserva_id, typeof antes === 'string' ? antes !== 'LISTA_ESPERA' && antes !== 'PENDIENTE_APROBACION' : null);
  }

  // Para hablarle de su cuota hace falta que la que pagaba siga viva y que ninguna otra reserva suya cuente ya esa
  // sesión (volvió a apuntarse, o la soltó tarde antes): una clase cuenta una sola vez.
  const filas = (reservas.data ?? []) as unknown as Fila[];
  if (filas.length === 0) return out;
  const cuotas = [...new Set(filas.flatMap(r => (r.cuota_suscripcion_id ? [r.cuota_suscripcion_id] : [])))];
  const [vivas, hermanas] = await Promise.all([
    admin.from('suscripciones').select('id').eq('studio_id', p.studioId).eq('socio_id', p.socioId)
      .in('estado', ['ACTIVA', 'PAUSADA']).in('id', cuotas),
    admin.from('reservas').select('id, sesion_id, estado, gasta_clase_cuota').eq('studio_id', p.studioId).eq('socio_id', p.socioId)
      .in('sesion_id', [...new Set(filas.map(r => r.sesion_id))]),
  ]);
  if (vivas.error || hermanas.error) return out;
  const enPie = new Set(((vivas.data ?? []) as { id: string }[]).map(s => s.id));
  const otras = (hermanas.data ?? []) as Hermana[];

  for (const r of filas) {
    const texto = desenlaceDeCancelacion(r, {
      claseCancelada: r.sesiones?.cancelada === true,
      recuperacionSinDevolver: p.conRecuperacionSinDevolver.has(r.id),
      teniaPlaza: tenia.get(r.id) ?? null,
      paraElla: true,
      cuotaEnPie: !!r.cuota_suscripcion_id && enPie.has(r.cuota_suscripcion_id)
        && !otras.some(o => o.id !== r.id && o.sesion_id === r.sesion_id && (o.estado !== 'CANCELADA' || o.gasta_clase_cuota === true)),
    });
    if (texto) out.set(r.id, texto);
  }
  return out;
}
