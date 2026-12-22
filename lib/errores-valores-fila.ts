// Quita de un error de Postgres/PostgREST los VALORES de la fila afectada.
//
// Postgres escribe en `details` el contenido de la fila que falló:
//   Failing row contains (id, studio, socio, LESION, «hernia L5», …)   ← CHECK / NOT NULL
//   Key (socio_id, inicio)=(socio-1, 2026-01-01) already exists.        ← UNIQUE
// y en `message`, a veces, el valor que no supo interpretar:
//   invalid input syntax for type date: "texto que escribió la usuaria"
// En tablas de salud (condiciones_salud, notas_progreso, respuestas_sesion,
// cuestionarios) ese contenido es categoría especial (art. 9 RGPD) y acababa en
// el log y en Sentry vía `reportDbError` y `detalle()`. Se conservan los NOMBRES
// de columna y el código (lo que sirve para depurar) y se quitan los valores.
//
// Puro y sin imports, para probarlo con node --test.

const OCULTO = '…';

export function quitarValoresDeFila(texto: string): string {
  return texto
    .replace(/Failing row contains \([\s\S]*\)/gi, `Failing row contains (${OCULTO})`)
    .replace(
      /Key \(([^)]*)\)=\([\s\S]*?\)(?= (?:already exists|is not present|is still referenced)|\.?\s*$)/gi,
      `Key ($1)=(${OCULTO})`,
    )
    .replace(/(invalid input syntax for [^:]+): "[^"]*"/gi, `$1: "${OCULTO}"`)
    .replace(/(invalid input value for enum [^:]+): "[^"]*"/gi, `$1: "${OCULTO}"`)
    // jsonb / arrays / números: Postgres repite el valor en el mensaje o en `details`.
    .replace(/(malformed [a-z ]+ literal): "[^"]*"/gi, `$1: "${OCULTO}"`)
    .replace(/\bToken "[^"]*" is invalid/gi, `Token "${OCULTO}" is invalid`)
    .replace(/\bvalue "[^"]*" is (out of range|too long)/gi, `value "${OCULTO}" is $1`);
}

interface ErrorConDetalle { message?: unknown; code?: unknown; details?: unknown; hint?: unknown; status?: unknown; name?: unknown }

/**
 * Copia SEGURA de un error para el log y Sentry: un `Error` nuevo cuyo mensaje
 * lleva message + code + details + hint ya sin valores de fila. Sin el stack
 * original (su primera línea repite el mensaje sin limpiar).
 */
export function errorSinValoresDeFila(error: unknown): Error {
  const e = (error ?? {}) as ErrorConDetalle;
  const trozos = [
    typeof error === 'string' ? error : typeof e.message === 'string' ? e.message : '',
    typeof e.code === 'string' && e.code ? `code=${e.code}` : '',
    typeof e.details === 'string' && e.details ? `details=${e.details}` : '',
    typeof e.hint === 'string' && e.hint ? `hint=${e.hint}` : '',
  ].filter(Boolean);
  const limpio = new Error(quitarValoresDeFila(trozos.join(' · ')) || '(sin detalle)');
  if (typeof e.name === 'string' && e.name) limpio.name = e.name;
  return limpio;
}

/**
 * Para Sentry: un `Error` corriente (con su stack) pasa tal cual si no arrastra
 * `details` ni valores de fila; cualquier otra cosa (el objeto de PostgREST, un
 * error con `details`) se sustituye por la copia sin valores.
 */
export function errorParaReporte(error: unknown): Error {
  if (error instanceof Error && !('details' in error) && quitarValoresDeFila(error.message) === error.message) {
    return error;
  }
  return errorSinValoresDeFila(error);
}
