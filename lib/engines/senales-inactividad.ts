import type { AutomationLog, Reserva, Sesion } from '@/lib/types';
import { esSinComprobar } from '../asistencia/sin-comprobar.ts';
import { hoyEnEstudio } from '../utils.ts';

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
  return soloFechas(asistidaPorSocio(reservas, sesiones, (fecha, previa) => fecha > previa));
}

/**
 * ¿Esta reserva se apuntó en un día posterior al de su clase? Es lo que hace una
 * importación de historial (`creado_en` = el día en que se importó). El mismo día
 * no cuenta: a quien llega sin reserva se la apunta con la clase ya empezada.
 */
export function apuntadaDespuesDeLaClase(creadoEn: string, inicioClase: string): boolean {
  const apuntada = new Date(creadoEn), clase = new Date(inicioClase);
  return apuntada > clase && hoyEnEstudio(apuntada) > hoyEnEstudio(clase);
}

/**
 * Los motores solo leen los registros de envío de los últimos 330 días
 * (`VENTANA_DEDUP_AUTOMATIZACIONES_DIAS`, lib/supabase-data.ts), con 30 de margen aquí:
 * de una ausencia más larga no se sabe si ya se avisó.
 */
const DIAS_CON_MEMORIA_DE_AVISOS = 300;

/**
 * Las socias a las que ningún motor escribe por su ausencia, aunque se detecte: su
 * última visita es historial incorporado (Tentare no vio empezar esa ausencia), o es
 * de hace tanto que ya no consta si se la avisó.
 *
 * DETECTAR y ESCRIBIR son cosas distintas. Que lleva 40 días sin venir es verdad y
 * se enseña (Clientas en riesgo, recomendaciones); pero que salga un mensaje solo
 * exige que la ausencia haya empezado aquí. Si no, importar el historial un lunes
 * manda de golpe «te echamos de menos» a media cartera, también a la que ayer
 * estaba en clase con el programa anterior. En cuanto viene una vez con Tentare
 * sale de esta lista y su siguiente ausencia se avisa como la de cualquiera.
 */
export function ausenciasSinAviso(reservas: readonly Reserva[], sesiones: readonly Sesion[], now: Date): Set<string> {
  const limite = now.getTime() - DIAS_CON_MEMORIA_DE_AVISOS * 86400000;
  const sinAviso = new Set<string>();
  for (const [socioId, a] of asistidaPorSocio(reservas, sesiones, (fecha, previa) => fecha > previa)) {
    if (new Date(a.fecha).getTime() < limite || apuntadaDespuesDeLaClase(a.creadoEn, a.fecha)) sinAviso.add(socioId);
  }
  return sinAviso;
}

/**
 * Su primera clase (la misma fecha: el día en que vino). Si antes tuvo otra en la
 * que nadie pasó lista, no sale: pudo venir entonces, y no se la puede felicitar por
 * su «primera». Una falta que marcó una persona no la excluye: esa vez no vino.
 */
export function primeraAsistidaPorSocio(reservas: readonly Reserva[], sesiones: readonly Sesion[]): Map<string, string> {
  const primera = soloFechas(asistidaPorSocio(reservas, sesiones, (fecha, previa) => fecha < previa));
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

interface Asistida { fecha: string; creadoEn: string }

function asistidaPorSocio(
  reservas: readonly Reserva[], sesiones: readonly Sesion[], gana: (fecha: string, previa: string) => boolean,
): Map<string, Asistida> {
  const inicioDe = new Map(sesiones.map(s => [s.id, s.inicio]));
  const porSocio = new Map<string, Asistida>();
  for (const r of reservas) {
    if (r.estado !== 'ASISTIDA') continue;
    const fecha = inicioDe.get(r.sesionId);
    if (!fecha) continue;
    const previa = porSocio.get(r.socioId);
    if (!previa || gana(fecha, previa.fecha)) porSocio.set(r.socioId, { fecha, creadoEn: r.creadoEn });
  }
  return porSocio;
}

const soloFechas = (m: Map<string, Asistida>): Map<string, string> => new Map([...m].map(([id, a]) => [id, a.fecha]));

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
