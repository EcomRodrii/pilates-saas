// Lo que se le dice al estudio antes de apagar «Permitir clase fija», y la llamada que lo cuenta.
import { authHeader } from '@/lib/api-client';

export interface Afectadas { reservas: number; clientas: number; politica: string | null; huella: string; confirmada: boolean; cambiado?: boolean }

export async function consultarApagado(planId: string, huella?: string): Promise<Afectadas | { error: string }> {
  const fallo = { error: 'No se han podido contar las reservas afectadas, así que no se ha guardado nada.' };
  try {
    const r = await fetch('/api/planes/apagar-clase-fija', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...await authHeader() },
      body: JSON.stringify({ planId, huella }),
    });
    const d = await r.json() as Partial<Afectadas> & { error?: string };
    if (typeof d.reservas === 'number' && typeof d.clientas === 'number' && typeof d.huella === 'string' && (r.ok || r.status === 409)) return d as Afectadas;
    return d.error ? { error: d.error } : fallo;
  } catch {
    return fallo;
  }
}

export function textoApagado(a: Afectadas): string {
  const cuantas = `${a.reservas} ${a.reservas === 1 ? 'reserva' : 'reservas'} de ${a.clientas} ${a.clientas === 1 ? 'clienta' : 'clientas'}`;
  const efecto = a.politica === 'LIBERAR'
    ? 'Se cancelarán sin aviso previo (a quien esté en pausa, cuando vuelva).'
    : a.politica === 'AVISAR_Y_LIBERAR'
      ? 'Se les avisará y, si siguen sin cuota que las cubra, se cancelarán a los 3 días.'
      : 'No se cancelan, pero dejan de estar cubiertas por la cuota y no se reservarán fechas nuevas.';
  return `${a.cambiado ? 'Las reservas han cambiado mientras confirmabas. ' : ''}Afecta a ${cuantas}. ${efecto}`;
}
