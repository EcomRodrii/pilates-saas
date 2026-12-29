import type { Studio } from '../types.ts';
import { ventaCerrada } from './venta-cerrada.ts';
import { inicioFuturo } from '../billing/inicio-servicio.ts';
import { hoyEnEstudio } from '../utils.ts';

/** ¿Puede el equipo asignar esta tarifa desde el panel? A la venta, o marcada como de venta interna (nunca archivada, ni un
 *  bono combinado con la venta cerrada: `asignar_plan_completo` lo rechaza). Sin `estudio`, el combinado cuenta como cerrado.
 *  La web, el widget y la app NO usan esto: para ellos solo cuenta `activo`. El servidor lo vuelve a comprobar. */
export function asignableEnPanel(
  p: { activo: boolean; ventaInterna?: boolean; archivadoEn?: string | null; tipo?: string; repartoSesiones?: unknown; inicioServicio?: string | null },
  estudio?: Pick<Studio, 'bonosCombinadosVentaAbierta'> | null,
): boolean {
  // Con fecha de inicio por llegar solo se vende online: la base rechazaría el alta.
  if (inicioFuturo(p.inicioServicio, hoyEnEstudio())) return false;
  return !p.archivadoEn && (p.activo || p.ventaInterna === true) && !ventaCerrada(p, estudio?.bonosCombinadosVentaAbierta);
}

/** Lo que dice el panel cuando no hay ninguna que asignar: por qué está vacío y las dos formas de arreglarlo. Las archivadas no
 *  cuentan, y un bono combinado con la venta cerrada tampoco: encender «Disponible para vender» no lo arregla. */
export function avisoSinAsignables(
  planes: { archivadoEn?: string | null; tipo?: string; repartoSesiones?: unknown }[],
  estudio?: Pick<Studio, 'bonosCombinadosVentaAbierta'> | null,
): { titulo: string; detalle: string } {
  const vivas = planes.filter((p) => !p.archivadoEn);
  const n = vivas.filter((p) => !ventaCerrada(p, estudio?.bonosCombinadosVentaAbierta)).length;
  return {
    titulo: 'No tienes tarifas para asignar',
    detalle: n === 0
      ? `${vivas.length > 0 ? 'La venta de bonos combinados está cerrada. ' : ''}Crea un bono o una cuota en Membresías y podrás asignarlo desde aquí.`
      : `${n === 1 ? 'Tu tarifa no está' : `Tus ${n} tarifas no están`} a la venta. En Membresías, pon ${n === 1 ? 'su' : 'el'} precio y enciende «Disponible para vender». Si no quieres venderla${n === 1 ? '' : 's'} todavía, enciende «Asignable desde el panel».`,
  };
}
