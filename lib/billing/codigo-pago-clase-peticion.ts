import type { PagoConCorreo } from './codigo-pago-clase';

/** Una dirección y nada más: ni nombre delante, ni comentarios, ni varias seguidas. */
const UNA_DIRECCION = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]+$/;

/** Lo que mandan las dos rutas del código (`app/api/public/pago-clase/codigo`): qué clase de qué estudio, y con qué correo. */
export function leerPagoConCorreo(body: Record<string, unknown> | null): PagoConCorreo | null {
  const texto = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
  const studioId = texto(body?.studioId, 100);
  const sesionId = texto(body?.sesionId, 100);
  const correo = texto(body?.correo, 254)?.toLowerCase();
  if (!studioId || !sesionId || !correo || !UNA_DIRECCION.test(correo)) return null;
  return { studioId, sesionId, correo };
}

/** El buzón al que llega: las formas de escribir una misma dirección (`ana+algo@`, `a.na@`) gastan el mismo cupo. Solo para contar, nunca para saber quién es. */
export function buzonDe(correo: string): string {
  const arroba = correo.lastIndexOf('@');
  return `${correo.slice(0, arroba).split('+')[0].replaceAll('.', '')}${correo.slice(arroba)}`;
}
