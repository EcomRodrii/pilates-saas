// Qué pasará de verdad si se libera una plaza. Con la clase llena `evaluar_reserva` no mira los topes de la cuota, pero la
// promoción (`promocionar_siguiente_espera`) y la aceptación de una oferta sí: sin esto la ficha prometía «incluida en tu
// cuota» a quien luego se salta en silencio, o a quien se le gastará un bono sin haberlo nombrado. Solo lee, con las
// mismas funciones y en el mismo orden que la promoción. No decide nada: las reglas siguen en la base de datos.
import type { SupabaseClient } from '@supabase/supabase-js';
import { hoyEnEstudio } from '../utils.ts';

export const SIN_PLAZA_POR_CUOTA = 'Tu cuota no tiene clases disponibles para esta: si se libera una plaza, no se te asignará.';
export const SIN_PLAZA_POR_BAJA = 'Tu cuota termina antes de esta clase: si se libera una plaza, no se te asignará.';

/** Con la plaza ya ofrecida no se puede hablar de «si se libera»: lo que la cubra lo decide el servidor al aceptarla. */
export const OFERTA_POR_ACEPTAR = 'Tienes una plaza ofrecida: al aceptarla se comprobará si tu cuota o tu bono la cubren.';

export async function avisoDeListaDeEspera(
  admin: SupabaseClient,
  p: { studioId: string; socioId: string; tipoClaseId: string; inicioISO: string },
  consultas: { tieneRecuperacion: () => Promise<boolean>; nombreDePlan: (suscripcionId: string) => Promise<string | null> },
): Promise<string | null> {
  const quien = { p_studio_id: p.studioId, p_socio_id: p.socioId, p_tipo_clase_id: p.tipoClaseId };
  const fecha = { ...quien, p_inicio: p.inicioISO };
  const [baja, mensual, semanal] = await Promise.all([
    admin.rpc('cuota_de_baja_ese_dia', fecha),
    admin.rpc('calcular_excede_limite_mensual', fecha),
    admin.rpc('calcular_excede_limite_semanal', fecha),
  ]);
  const fallo = baja.error ?? mensual.error ?? semanal.error;
  if (fallo) throw new Error(`topes de la lista de espera: ${fallo.message}`);
  const semana = (Array.isArray(semanal.data) ? semanal.data[0] : semanal.data) as { excede_total?: boolean; excede_tipo?: boolean } | null;
  // La cuota se da de baja antes del día de la clase: no la paga ella aunque los topes estén libres.
  const deBaja = baja.data === true;
  const delMes = mensual.data === true;
  const excede = delMes || !!semana?.excede_total || !!semana?.excede_tipo;
  if (!deBaja && !excede) return null;
  const conRecuperacion = async () => !delMes && excede && await consultas.tieneRecuperacion();
  const RECUPERACION = 'Si se libera una plaza, usarás una de tus recuperaciones.';
  if (!deBaja && await conRecuperacion()) return RECUPERACION;
  const bono = await admin.rpc('bono_de_respaldo', { ...quien, p_dia_clase: hoyEnEstudio(new Date(p.inicioISO)) });
  if (bono.error) throw new Error(`bono_de_respaldo: ${bono.error.message}`);
  if (bono.data) {
    const nombre = await consultas.nombreDePlan(bono.data as string);
    return `Tu cuota no cubre esta clase: si se libera una plaza, se descontará 1 clase de ${nombre ?? 'tu bono'}.`;
  }
  if (deBaja) {
    const exige = await admin.rpc('reserva_exige_plan', { p_studio_id: p.studioId, p_tipo_clase_id: p.tipoClaseId });
    if (exige.error) throw new Error(`reserva_exige_plan: ${exige.error.message}`);
    if (exige.data === true) return SIN_PLAZA_POR_BAJA;
    if (!excede) return null;
    if (await conRecuperacion()) return RECUPERACION;
  }
  return SIN_PLAZA_POR_CUOTA;
}
