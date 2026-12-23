// Qué pasará de verdad si se libera una plaza. Con la clase llena `evaluar_reserva` no mira los topes de la cuota, pero la
// promoción (`promocionar_siguiente_espera`) y la aceptación de una oferta sí: sin esto la ficha prometía «incluida en tu
// cuota» a quien luego se salta en silencio, o a quien se le gastará un bono sin haberlo nombrado. Solo lee, con las
// mismas funciones y en el mismo orden que la promoción. No decide nada: las reglas siguen en la base de datos.
import type { SupabaseClient } from '@supabase/supabase-js';

export const SIN_PLAZA_POR_CUOTA = 'Tu cuota no tiene clases disponibles para esta: si se libera una plaza, no se te asignará.';

export async function avisoDeListaDeEspera(
  admin: SupabaseClient,
  p: { studioId: string; socioId: string; tipoClaseId: string; inicioISO: string },
  consultas: { tieneRecuperacion: () => Promise<boolean>; nombreDePlan: (suscripcionId: string) => Promise<string | null> },
): Promise<string | null> {
  const quien = { p_studio_id: p.studioId, p_socio_id: p.socioId, p_tipo_clase_id: p.tipoClaseId };
  const [mensual, semanal] = await Promise.all([
    admin.rpc('calcular_excede_limite_mensual', { ...quien, p_inicio: p.inicioISO }),
    admin.rpc('calcular_excede_limite_semanal', { ...quien, p_inicio: p.inicioISO }),
  ]);
  if (mensual.error || semanal.error) throw new Error(`topes de la lista de espera: ${(mensual.error ?? semanal.error)!.message}`);
  const semana = (Array.isArray(semanal.data) ? semanal.data[0] : semanal.data) as { excede_total?: boolean; excede_tipo?: boolean } | null;
  const delMes = mensual.data === true;
  if (!delMes && !semana?.excede_total && !semana?.excede_tipo) return null;
  if (!delMes && await consultas.tieneRecuperacion()) return 'Si se libera una plaza, usarás una de tus recuperaciones.';
  const bono = await admin.rpc('bono_de_respaldo', quien);
  if (bono.error) throw new Error(`bono_de_respaldo: ${bono.error.message}`);
  if (!bono.data) return SIN_PLAZA_POR_CUOTA;
  const nombre = await consultas.nombreDePlan(bono.data as string);
  return `Tu cuota no cubre esta clase: si se libera una plaza, se descontará 1 clase de ${nombre ?? 'tu bono'}.`;
}
