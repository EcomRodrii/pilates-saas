// Lo que se le dice al estudio antes de un cambio de tarifa que afecta a reservas de clase fija ya hechas.
import type { FijasPorConfirmar } from '@/lib/supabase-data';

export function textoApagado(a: FijasPorConfirmar): string {
  const cuantas = `${a.reservas} ${a.reservas === 1 ? 'reserva' : 'reservas'} de ${a.clientas} ${a.clientas === 1 ? 'clienta' : 'clientas'}`;
  const efecto = a.politica === 'LIBERAR'
    ? 'Se cancelarán sin aviso previo (a quien esté en pausa, cuando vuelva).'
    : a.politica === 'AVISAR_Y_LIBERAR'
      ? 'Se les avisará y, si siguen sin cuota que las cubra, se cancelarán a los 3 días (a quien esté en pausa, cuando vuelva).'
      : 'No se cancelan, pero dejan de estar cubiertas por la cuota y no se reservarán fechas nuevas.';
  return `${a.cambiado ? 'Las reservas han cambiado mientras confirmabas. ' : ''}Afecta a ${cuantas}. ${efecto}`;
}
