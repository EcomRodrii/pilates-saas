// Cuando falla lo que hay delante de Supabase (Cloudflare sin resolver su DNS, un 502…), no contesta
// PostgREST con su JSON: llega una página HTML entera. postgrest-js solo reintenta el 503 y el 520, así
// que cualquier otro tumbaba la pantalla a la primera, y el HTML acababa de mensaje de error en Sentry.
//
// Aquí: las lecturas se reintentan dos veces y, si sigue fallando, el error se cuenta en una frase.
// Las escrituras NO se repiten: no sabemos si la primera llegó a hacerse.
//
// Sin imports ni `@/`: así lo prueba `node --test`.

/** Estos dos ya los reintenta postgrest-js; repetirlos aquí los multiplicaría. */
const LOS_REINTENTA_LA_LIBRERIA = [503, 520];

const ESPERAS_MS = [500, 1500];

const esPaginaDeError = (r: Response) => !r.ok && (r.headers.get('content-type') ?? '').includes('text/html');

export function crearFetchSupabase(base: typeof fetch = fetch, esperas: readonly number[] = ESPERAS_MS): typeof fetch {
  return async (input, init) => {
    const metodo = (init?.method ?? 'GET').toUpperCase();
    const esLectura = metodo === 'GET' || metodo === 'HEAD';
    for (let intento = 0; ; intento++) {
      const r = await base(input, init);
      if (!esPaginaDeError(r)) return r;
      // Sin `await`: soltar el cuerpo no puede dejar la petición colgada.
      void r.body?.cancel().catch(() => {});
      if (esLectura && intento < esperas.length && !LOS_REINTENTA_LA_LIBRERIA.includes(r.status)) {
        await new Promise((listo) => setTimeout(listo, esperas[intento]));
        continue;
      }
      return new Response(
        JSON.stringify({ message: `Supabase no responde (HTTP ${r.status}, página de error en vez de datos)` }),
        { status: r.status, statusText: r.statusText, headers: { 'content-type': 'application/json' } },
      );
    }
  };
}
