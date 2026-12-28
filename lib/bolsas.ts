// Las bolsas de un bono combinado: qué actividad paga cada una, cuánto le queda y por qué no paga una clase concreta.
//
// Es la gemela de `bono_paga_clase` (migr 20261228120000): si cambia una, cambia la otra. Puro, sin `@/` y sin mirar el
// reloj, para que lo usen igual el panel, la web y la app de la alumna, y para contestar «¿podría reservar esto?» sin
// crear ni venta ni reserva.
import type { Bolsa } from './types.ts';

/** Lee la columna `suscripciones.bolsas`. Cualquier cosa que no sean bolsas es «sin bolsas». */
export function leerBolsas(valor: unknown): Bolsa[] | null {
  if (!Array.isArray(valor) || valor.length === 0) return null;
  const bien = valor.every((b) => b && typeof b === 'object' && typeof b.id === 'string' && Array.isArray(b.tipos)
    && Number.isInteger(b.sesiones) && Number.isInteger(b.restantes));
  return bien ? (valor as Bolsa[]) : null;
}

/** La bolsa que paga esa actividad. Una actividad está en una como mucho, así que nunca hay que elegir. */
export function bolsaDe<T extends { tipos: readonly string[] }>(bolsas: readonly T[], tipoClaseId: string | null | undefined): T | null {
  return tipoClaseId ? bolsas.find((b) => b.tipos.includes(tipoClaseId)) ?? null : null;
}

/**
 * ¿Es de pago único? Un bono combinado no se renueva: la base no lo recarga, así que se compra otro. Lo dice la compra
 * (`bolsas` con algo, también la marca `[]` de una importada ya terminada) o su tarifa, si reparte sesiones: una compra
 * anterior al reparto no lleva bolsas.
 */
export function esDePagoUnico(bolsas: unknown, tarifa: { tipo?: string | null; reparto?: unknown } | null | undefined): boolean {
  return bolsas != null || (tarifa?.tipo === 'BONO' && tarifa.reparto != null);
}

/**
 * Entre cuáles de sus compras se elige la que se renueva cuando no dice cuál. La usan la ruta y la app, para que el botón
 * no ofrezca lo que el servidor va a rechazar: una de pago único no le tapa la cuota o el bono normal que tenga activo.
 */
export function candidatasARenovar<T extends { estado: string | null }>(filas: readonly T[], pagoUnico: (fila: T) => boolean): readonly T[] {
  const normales = filas.filter((f) => f.estado === 'ACTIVA' && !pagoUnico(f));
  return normales.length ? normales : filas;
}

export type NoPaga = 'CADUCADO' | 'NO_CUBRE' | 'BOLSA_AGOTADA' | 'CADUCA_ANTES';

/**
 * Por qué ese bono combinado no paga esa clase; `null` = la paga.
 *
 * La clase tiene que caer dentro de la caducidad (el último día vale entero), y que sobren sesiones en otra bolsa no
 * ayuda: nunca se toman de la de otra actividad.
 */
export function porQueNoPaga(
  bono: { bolsas: readonly Bolsa[]; fechaFin: string | null },
  clase: { tipoClaseId: string | null | undefined; hoyISO: string; diaClaseISO?: string | null },
): NoPaga | null {
  if (bono.fechaFin && bono.fechaFin < clase.hoyISO) return 'CADUCADO';
  const bolsa = bolsaDe(bono.bolsas, clase.tipoClaseId);
  if (!bolsa) return 'NO_CUBRE';
  if (bolsa.restantes <= 0) return 'BOLSA_AGOTADA';
  if (bono.fechaFin && clase.diaClaseISO && bono.fechaFin < clase.diaClaseISO) return 'CADUCA_ANTES';
  return null;
}

const diaEscrito = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export type CodigoBonoCombinado = 'bolsa-agotada' | 'bono-caduca-antes' | 'bono-caducado';
/** `error` se lo lee la alumna («tu bono»); `enPanel`, el mostrador («su bono»). */
export interface RechazoBonoCombinado { codigo: CodigoBonoCombinado; error: string; enPanel: string }

/** ¿Ese aviso es uno de los de aquí abajo? Comprando otro bono se arregla (`seArreglaComprando`). */
export const esRechazoDeBonoCombinado = (mensaje: string): boolean =>
  /tu bono (caduca el .+, antes de esta clase|caducó el )|sesiones de tu bono para esta actividad/i.test(mensaje);

/**
 * Lo que se le dice a quien tiene un bono combinado y esa clase no le entra. `null` = ninguno de los suyos habla de esa
 * actividad (o se la paga): vale el mensaje de siempre («no incluye este tipo de clase», «necesitas un plan»).
 *
 * Con varios, el que está más cerca de servir: el que caduca antes de la clase, el que ya gastó esa actividad y, al
 * final, el caducado.
 */
export function rechazoDeBonoCombinado(
  socioId: string,
  suscripciones: readonly { socioId: string; estado: string; fechaFin: string | null; bolsas?: Bolsa[] }[],
  clase: { tipoClaseId: string | null | undefined; hoyISO: string; diaClaseISO?: string | null },
): RechazoBonoCombinado | null {
  const suyos = suscripciones.flatMap((s) =>
    (s.socioId === socioId && s.bolsas && (s.estado === 'ACTIVA' || s.estado === 'EXPIRADA')
      ? [{ ...s, bolsas: s.bolsas, motivo: porQueNoPaga({ bolsas: s.bolsas, fechaFin: s.fechaFin }, clase) }] : []));
  if (suyos.some((s) => s.motivo === null && s.estado === 'ACTIVA')) return null;
  const deEsaActividad = suyos.filter((s) => bolsaDe(s.bolsas, clase.tipoClaseId))
    .sort((a, b) => (b.fechaFin ?? '9999').localeCompare(a.fechaFin ?? '9999'));
  const con = (m: NoPaga) => deEsaActividad.find((s) => s.motivo === m);

  const antes = con('CADUCA_ANTES');
  if (antes) {
    const cuando = `bono caduca el ${diaEscrito(antes.fechaFin!)}, antes de esta clase`;
    return { codigo: 'bono-caduca-antes', error: `Tu ${cuando}`, enPanel: `Su ${cuando}` };
  }
  if (con('BOLSA_AGOTADA')) {
    const otras = suyos.filter((s) => s.motivo !== 'CADUCADO').flatMap((s) => s.bolsas).reduce((n, b) => n + b.restantes, 0);
    const resto = otras === 0 ? '' : otras === 1 ? '. La que te queda es para otra actividad' : `. Las ${otras} que te quedan son para otras actividades`;
    return {
      codigo: 'bolsa-agotada',
      error: `Ya has usado las sesiones de tu bono para esta actividad${resto}`,
      enPanel: `Ya ha usado las sesiones de su bono para esta actividad${resto.replace('te queda', 'le queda')}`,
    };
  }
  const caducado = con('CADUCADO');
  if (!caducado) return null;
  const cuando = `bono caducó el ${diaEscrito(caducado.fechaFin!)}`;
  return { codigo: 'bono-caducado', error: `Tu ${cuando}`, enPanel: `Su ${cuando}` };
}
