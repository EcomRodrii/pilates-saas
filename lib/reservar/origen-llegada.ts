// Por dónde llegó una visita a la web de reservas: la etiqueta que acaba en
// `socios.origen_lead`, `widget_eventos.origen` y `consultas_contacto.origen`.
//
// Sin imports ni `@/`: `node --test --experimental-strip-types` no resuelve ese
// alias, y un test que lo use no falla — deja de ejecutarse.
//
// Mismo formato que la etiqueta del constructor de widgets (`ETIQUETA_VALIDA`
// en lib/widgets/config.ts): letras, números, `_` y `-`, hasta 40. Así la
// etiqueta de un widget pasa intacta y el panel la sigue agrupando igual.
//
// Es la ÚNICA puerta: el navegador la usa para no mandar basura, y el servidor
// la vuelve a pasar antes de escribir, porque lo que llega a un endpoint
// público lo puede escribir cualquiera.

export const MAX_ORIGEN = 40;

const pareceTelefono = (v: string) => /^[\d\s().+-]+$/.test(v) && (v.match(/\d/g)?.length ?? 0) >= 9;

/**
 * Deja una etiqueta de origen guardable, o `null` si no la hay.
 *
 * - Un valor con `@` se descarta entero: es un correo (alguien pegó el suyo en
 *   un enlace) y una atribución no justifica guardar un dato personal. Se
 *   mira tras NFKC, para que una arroba de ancho completo (`＠`) no se cuele.
 * - Lo mismo un número de teléfono: solo cifras (con `+`, espacios, puntos,
 *   guiones o paréntesis) y al menos 9.
 * - Lo que no sea letra, número, `_` o `-` pasa a `-` (`flyer gimnasio` →
 *   `flyer-gimnasio`), sin guiones al principio ni al final.
 * - Se corta a {@link MAX_ORIGEN}. No se cambian mayúsculas: las etiquetas que
 *   ya existen se agrupan tal cual están escritas.
 */
export function normalizarOrigen(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const v = valor.normalize('NFKC').trim();
  if (!v || v.includes('@') || pareceTelefono(v)) return null;
  const limpio = v
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, MAX_ORIGEN)
    .replace(/-+$/, '');
  return limpio || null;
}

/** Lo mínimo que hace falta de `URLSearchParams` (y de `ReadonlyURLSearchParams`). */
export interface ParametrosUrl {
  get(nombre: string): string | null;
}

/**
 * El origen que trae la URL. Manda `?ref=` (la etiqueta del widget o del
 * enlace que creó el estudio). Si no hay, se usan las UTM de un anuncio o de
 * una publicación: `utm_source`, y `utm_campaign` detrás si viene
 * (`instagram-navidad`). Sin `utm_source` no hay origen: una campaña suelta
 * no dice de qué canal vino.
 */
export function origenDeLlegada(params: ParametrosUrl | null | undefined): string | null {
  if (!params) return null;
  const ref = normalizarOrigen(params.get('ref'));
  if (ref) return ref;
  const fuente = normalizarOrigen(params.get('utm_source'));
  if (!fuente) return null;
  const campana = normalizarOrigen(params.get('utm_campaign'));
  return normalizarOrigen(campana ? `${fuente}-${campana}` : fuente);
}
