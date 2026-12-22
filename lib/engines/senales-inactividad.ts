import type { AutomationLog, Reserva, Sesion } from '@/lib/types';
import { esSinComprobar } from '../asistencia/sin-comprobar.ts';

// Última asistencia real (reserva ASISTIDA) por socia — señal compartida
// entre automation-engine.ts (AUSENCIA_DIAS) y marketing-automation-engine.ts
// (INACTIVIDAD_30D). Antes cada motor la calculaba por su cuenta con el
// mismo criterio exacto; vivir en un solo sitio evita que diverjan en
// silencio si algún día cambia qué cuenta como "asistencia".
//
// La fecha es la de la CLASE, no `creadoEn` (cuándo se reservó): una plaza fija
// se reserva hasta 180 días antes, y a quien vino ayer se le escribía «te
// echamos de menos». `sesiones` tiene que traer todo el historial.
export function ultimaAsistidaPorSocio(reservas: readonly Reserva[], sesiones: readonly Sesion[]): Map<string, string> {
  return asistidaPorSocio(reservas, sesiones, (fecha, previa) => fecha > previa);
}

/**
 * Su primera clase (la misma fecha: el día en que vino). Si antes tuvo otra en la
 * que nadie pasó lista, no sale: pudo venir entonces, y no se la puede felicitar por
 * su «primera». Una falta que marcó una persona no la excluye: esa vez no vino.
 */
export function primeraAsistidaPorSocio(reservas: readonly Reserva[], sesiones: readonly Sesion[]): Map<string, string> {
  const primera = asistidaPorSocio(reservas, sesiones, (fecha, previa) => fecha < previa);
  const inicioDe = new Map(sesiones.map(s => [s.id, s]));
  for (const r of reservas) {
    if (r.estado !== 'CONFIRMADA' && !esSinComprobar(r.estado, r.asistenciaOrigen)) continue;
    const sesion = inicioDe.get(r.sesionId);
    const suya = primera.get(r.socioId);
    if (sesion && !sesion.cancelada && suya && sesion.inicio < suya) primera.delete(r.socioId);
  }
  return primera;
}

/**
 * Con reservas o clases leídas a medias (`datosIncompletos`), a quien vino ayer se
 * le escribiría «te echamos de menos». Mejor fallar y reintentar que mandar eso.
 */
export function exigirHistorialCompleto(datosIncompletos: readonly string[]): void {
  const faltan = datosIncompletos.filter(t => t === 'sesiones' || t === 'reservas');
  if (faltan.length > 0) throw new Error(`automatizaciones: lectura a medias de ${faltan.join(' y ')}`);
}

function asistidaPorSocio(
  reservas: readonly Reserva[], sesiones: readonly Sesion[], gana: (fecha: string, previa: string) => boolean,
): Map<string, string> {
  const inicioDe = new Map(sesiones.map(s => [s.id, s.inicio]));
  const porSocio = new Map<string, string>();
  for (const r of reservas) {
    if (r.estado !== 'ASISTIDA') continue;
    const fecha = inicioDe.get(r.sesionId);
    if (!fecha) continue;
    const previa = porSocio.get(r.socioId);
    if (!previa || gana(fecha, previa)) porSocio.set(r.socioId, fecha);
  }
  return porSocio;
}

// Dedup CRUZADO entre los dos motores de "socia inactiva" (AUSENCIA_DIAS del
// motor clásico e INACTIVIDAD_30D del motor de marketing) — ver
// docs/marketing-solape-motores-diseno.md §2. Ambos escriben en la misma
// tabla física `automation_logs` (uno en la columna ruleId, el otro en
// automatizacionId), así que el cruce no necesita tabla nueva: basta marcar
// cada log relacionado con inactividad con este prefijo en `detalle` y mirar
// TODOS los logs de la socia, sin filtrar por de qué motor vinieron.
export const MARCA_INACTIVIDAD = '[INACTIVIDAD]';

// Ventana corta a propósito (72h, no la ventana de dedup propia de cada
// motor): el objetivo es solo evitar que ambos crons disparen el mismo día o
// el día siguiente por una coincidencia de umbrales, no impedir que las dos
// secuencias convivan a lo largo del tiempo si el estudio de verdad las
// quiere activas las dos (caso de uso legítimo documentado en
// marketing-automation-engine.ts).
export function huboAvisoInactividadReciente(
  logs: AutomationLog[],
  socioId: string,
  now: Date,
  ventanaHoras = 72,
): boolean {
  const ventanaMs = ventanaHoras * 3600000;
  return logs.some(l =>
    l.socioId === socioId &&
    l.resultado !== 'FALLIDO' &&
    l.detalle.startsWith(MARCA_INACTIVIDAD) &&
    (now.getTime() - new Date(l.ejecutadoEn).getTime()) < ventanaMs
  );
}
