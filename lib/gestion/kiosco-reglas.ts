// El modo kiosco de Manager: un móvil o una tableta en la puerta, donde cada persona escanea su propio QR.
// Puro y sin `@/` (kiosco-reglas.test.ts).
//
// Delante no hay nadie del equipo: lo que se lee es para quien entra, y puede verlo quien venga detrás. Por eso nunca
// dice por qué no pasa (un impago, una baja, sin reserva): solo que se acerque a recepción, que lo ve en su escáner.
//
// Se sale con un PIN que elige quien lo enciende. Es para que nadie de paso llegue a la agenda o a los clientes, no una
// cerradura: quien pueda abrir las herramientas del navegador ya tiene el dispositivo. Los permisos los pone el servidor.

import { horaAcceso } from '../acceso/textos-acceso.ts';
import type { RespuestaEscaneo } from '../acceso/escanear-servidor.ts';

export const CLAVE_KIOSCO = 'tentare-manager-kiosco';

export interface MarcaKiosco {
  /** De quién es la sesión que lo encendió. Entrar con otra cuenta (con su contraseña) lo apaga. */
  userId: string;
  sal: string;
  hash: string;
  fallos: number;
  /** Hasta cuándo no se prueban más PIN. */
  hasta: number;
}

const FALLOS_MAX = 5;
const ESPERA_MS = 30_000;

export const pinValido = (pin: string): boolean => /^\d{4}$/.test(pin);

async function resumen(pin: string, sal: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${sal}:${pin}`));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function crearMarca(userId: string, pin: string): Promise<MarcaKiosco> {
  const sal = crypto.randomUUID();
  return { userId, sal, hash: await resumen(pin, sal), fallos: 0, hasta: 0 };
}

export function leerMarca(crudo: string | null): MarcaKiosco | null {
  if (!crudo) return null;
  try {
    const m = JSON.parse(crudo) as Partial<MarcaKiosco> | null;
    if (typeof m?.userId !== 'string' || typeof m.sal !== 'string' || typeof m.hash !== 'string') return null;
    return { userId: m.userId, sal: m.sal, hash: m.hash, fallos: Number(m.fallos) || 0, hasta: Number(m.hasta) || 0 };
  } catch {
    return null;
  }
}

/** ¿El kiosco de este dispositivo es de quien está dentro? El que encendió otra cuenta no cuenta para ella; sin saber quién es, sí. */
export const kioscoDe = (marca: MarcaKiosco | null, quien: string | null): boolean => marca !== null && (quien === null || marca.userId === quien);

export type PruebaPin = { ok: true } | { ok: false; marca: MarcaKiosco; error: string };

/** Prueba el PIN. Cada cinco fallos seguidos hay que esperar (la marca se guarda: recargar no la salta). */
export async function probarPin(m: MarcaKiosco, pin: string, ahora: number): Promise<PruebaPin> {
  const esperar = (hasta: number) => `Demasiados intentos. Prueba otra vez en ${Math.ceil((hasta - ahora) / 1000)} segundos.`;
  // Con el reloj del dispositivo cambiado, la espera no puede ser más larga de lo que es.
  const hasta = Math.min(m.hasta, ahora + ESPERA_MS);
  if (hasta > ahora) return { ok: false, marca: { ...m, hasta }, error: esperar(hasta) };
  if (await resumen(pin, m.sal) === m.hash) return { ok: true };
  const fallos = m.fallos + 1;
  if (fallos < FALLOS_MAX) return { ok: false, marca: { ...m, fallos, hasta: 0 }, error: 'Ese no es el PIN.' };
  return { ok: false, marca: { ...m, fallos: 0, hasta: ahora + ESPERA_MS }, error: esperar(ahora + ESPERA_MS) };
}

export interface TextoKiosco { tono: 'bien' | 'aviso'; titulo: string; texto: string }

const PASA = { titulo: 'Pasa por recepción', texto: 'Te atienden en un momento.' };
export const NO_ES_TU_QR = 'Ese código no es tu QR de acceso.';

/**
 * Lo que dice la puerta sin nadie escaneando. Lo que falle se queda dentro: del servidor solo llega aquí que algo ha
 * fallado, nunca su texto (puede hablar de los pagos del estudio), y tampoco se cuenta que el estudio está cerrado.
 */
export function textoPuerta(
  p: { cerrado: boolean; qrAcceso: boolean; enLinea: boolean; sinCamara: boolean; error: string | null },
): Pick<TextoKiosco, 'titulo' | 'texto'> {
  if (p.cerrado) return PASA;
  if (!p.qrAcceso) return { ...PASA, texto: 'El control de acceso con QR está desactivado.' };
  if (!p.enLinea) return { ...PASA, texto: 'Ahora no hay conexión.' };
  if (p.sinCamara || (p.error && p.error !== NO_ES_TU_QR)) return PASA;
  return { titulo: 'Enseña tu QR', texto: p.error ?? 'Está en tu app, en Perfil → QR de acceso' };
}

/** «Reformer · 18:30 · Sala 1». El espacio de antes del punto no se parte: si no cabe, el punto no empieza renglón. */
export function lineaDeClase(c: { nombre: string; inicio: string; sala: string | null }): string {
  return [c.nombre, horaAcceso(c.inicio), c.sala].filter(Boolean).join('\u00a0· ');
}

/** Lo que ve quien acaba de enseñar su QR. */
export function textoKiosco(
  r: Pick<RespuestaEscaneo, 'veredicto' | 'motivo' | 'alumna' | 'clase' | 'asistenciaMarcada' | 'asistenciaAlTerminar' | 'porMarcar'>,
): TextoKiosco {
  if (r.motivo === 'VARIAS_CLASES') return { tono: 'aviso', titulo: '¿A qué clase vienes?', texto: '' };
  // El equipo le quitó la asistencia: la vuelve a poner una persona, no su QR.
  if (r.porMarcar) return { tono: 'aviso', ...PASA };
  if (r.motivo === 'YA_ENTRO') return { tono: 'aviso', titulo: 'Tu entrada ya estaba apuntada', texto: 'Si no has sido tú, avisa en recepción.' };
  // Que pase no basta: si su asistencia no queda registrada (ahora, o sola al terminar), la tienen que marcar en recepción.
  if (r.veredicto !== 'PERMITIDO' || !(r.asistenciaMarcada || r.asistenciaAlTerminar)) return { tono: 'aviso', ...PASA };
  const nombre = r.alumna?.nombre.trim().split(/\s+/)[0];
  return {
    tono: 'bien',
    titulo: nombre ? `Hola, ${nombre}` : 'Adelante',
    texto: r.clase ? lineaDeClase(r.clase) : '',
  };
}
