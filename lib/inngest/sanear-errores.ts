// Inngest (EE. UU.) guarda nombre, mensaje, pila y `cause` de cada error que
// lanza un paso o una función, y el cifrado de extremo a extremo no los cubre.
// El mensaje de un error de base de datos o de un proveedor puede llevar datos
// de clientas, así que a Inngest solo sale `Fallo interno [CODIGO]`. El error
// original va a Sentry, que ya lo sanea (lib/sentry-scrub.ts).
import * as Sentry from '@sentry/nextjs';
import { Middleware, NonRetriableError, RetryAfterError, StepError } from 'inngest';

const SANEADO = /^Fallo interno \[[A-Z0-9_]+\]$/;
// Solo códigos técnicos de Postgres/PostgREST; cualquier otro `code` se ignora.
const CODIGO_BD = /^(PGRST\d{3}|(08|22|23|25|40|42|53|54|55|57|58|P0|XX)[0-9A-Z]{3})$/;

type Posible = { name?: unknown; message?: unknown; code?: unknown; retryAfter?: string };

export function codigoDeError(error: unknown): string {
  const e = (error ?? {}) as Posible;
  if (typeof e.code === 'string' && CODIGO_BD.test(e.code)) return `BD_${e.code}`;
  if (e.name === 'NonRetriableError') return 'NO_REINTENTABLE';
  if (e.name === 'RetryAfterError') return 'REINTENTO_DIFERIDO';
  if (e.name === 'TypeError') return 'TIPO';
  return 'INTERNO';
}

/**
 * El error que se puede entregar a Inngest. Conserva lo que decide el reintento:
 * la clase (`NonRetriableError`, `RetryAfterError` con su plazo) y, en un
 * `StepError`, el MISMO objeto — el SDK lo reconoce por identidad para no
 * reintentar un paso que ya agotó los suyos.
 */
export function errorParaInngest(error: unknown): Error {
  const e = (error ?? {}) as Posible;
  const previo = typeof e.message === 'string' && SANEADO.test(e.message) ? e.message : null;
  const mensaje = previo ?? `Fallo interno [${codigoDeError(error)}]`;

  // `instanceof`: su `name` es el del error original del paso, no «StepError».
  if (error instanceof StepError) {
    if (error.name !== 'NonRetriableError' && error.name !== 'RetryAfterError') error.name = 'Error';
    error.message = mensaje;
    error.stack = '';
    delete (error as { cause?: unknown }).cause;
    delete (error as { code?: unknown }).code;
    return error;
  }

  let limpio: Error;
  if (e.name === 'NonRetriableError') {
    limpio = new NonRetriableError(mensaje);
  } else if (e.name === 'RetryAfterError') {
    // El plazo ya viene normalizado: pasarlo por el constructor lo reinterpretaría.
    limpio = Object.assign(new RetryAfterError(mensaje, 1000), { retryAfter: e.retryAfter });
  } else {
    limpio = new Error(mensaje);
  }
  limpio.stack = '';
  delete (limpio as { cause?: unknown }).cause;
  return limpio;
}

/** El código que puso el saneado; de cualquier otro mensaje no se copia nada. */
export function codigoDeFallo(error: unknown): string {
  const mensaje = (error as { message?: unknown } | undefined)?.message;
  const codigo = typeof mensaje === 'string' ? /^Fallo interno \[([A-Z0-9_]+)\]$/.exec(mensaje)?.[1] : undefined;
  return codigo ?? 'SIN_CODIGO';
}

async function lanzarSaneado(next: () => Promise<unknown>, funcion: string): Promise<unknown> {
  try {
    return await next();
  } catch (error) {
    // Un StepError ya salió saneado del paso que falló: no se avisa dos veces.
    if (!(error instanceof StepError)) {
      // Si el aviso falla, el error que sale tiene que seguir siendo el saneado.
      try {
        Sentry.captureException(error, {
          tags: { area: 'inngest', function_id: funcion, codigo: codigoDeError(error) },
        });
        await Sentry.flush(2000);
      } catch {
        console.error('[inngest] no se pudo avisar a Sentry del fallo de', funcion);
      }
    }
    throw errorParaInngest(error);
  }
}

export class SanearErroresMiddleware extends Middleware.BaseMiddleware {
  readonly id = 'tentare:sanear-errores';

  // Cada intento de un `step.run` / `step.sendEvent`.
  override wrapStepHandler({ next, fn }: Middleware.WrapStepHandlerArgs) {
    return lanzarSaneado(next, fn.id());
  }

  // Lo que se lanza fuera de un paso, incluido el `onFailure` de una función.
  override wrapFunctionHandler({ next, fn }: Middleware.WrapFunctionHandlerArgs) {
    return lanzarSaneado(next, fn.id());
  }
}
