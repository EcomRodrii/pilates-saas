// La decisión del proxy para /editions, separada para poder probarla sin Next.
import { aprobadasDe, rutaGestionada, rutaPublica, VARIABLE_APROBADAS } from './publicacion.ts';
import { claveConfigurada, vistaPreviaValida, VARIABLE_CLAVE_VISTA_PREVIA } from './vista-previa.ts';

export type DecisionPuerta =
  /** No es una ruta de Editions: el proxy sigue como siempre. */
  | 'no-aplica'
  /** Publicada: se sirve a todo el mundo. */
  | 'abierta'
  /** No publicada, pero con vista previa válida: se sirve sin indexar. */
  | 'vista-previa'
  /** No publicada y sin vista previa: 404, como si no existiera. */
  | 'cerrada';

/** La ruta a la que se reescribe una edición cerrada: no existe, así que Next responde su 404 de siempre. */
export const RUTA_CERRADA = '/__editions-no-publicada';

type Entorno = Record<string, string | undefined>;

export async function decidirPuerta(pathname: string, cookie: string | undefined, entorno: Entorno, ahora: number): Promise<DecisionPuerta> {
  const ruta = rutaGestionada(pathname);
  if (!ruta) return 'no-aplica';
  if (rutaPublica(ruta, ahora, aprobadasDe(entorno[VARIABLE_APROBADAS]))) return 'abierta';
  return (await vistaPreviaValida(cookie, claveConfigurada(entorno[VARIABLE_CLAVE_VISTA_PREVIA]), ahora)) ? 'vista-previa' : 'cerrada';
}
