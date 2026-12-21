// Un PostgREST de mentira para probar código de servidor sin base de datos: tablas en memoria y los filtros
// que ese código usa de verdad (eq, is, not, in, ilike, gt, or/and). Cualquier otro filtro revienta, para que
// una consulta nueva no pase en verde sin mirarse.
export type Fila = Record<string, unknown>;

const lista = (v: string) => v.replace(/^\(|\)$/g, '').split(',').filter(Boolean);

/** Corta por comas de primer nivel: `a.eq.1,and(b.in.(x,y),c.eq.true)`. */
function trozos(s: string): string[] {
  const salida: string[] = [];
  let nivel = 0;
  let actual = '';
  for (const c of s) {
    if (c === '(') nivel++;
    if (c === ')') nivel--;
    if (c === ',' && nivel === 0) { salida.push(actual); actual = ''; } else actual += c;
  }
  return actual ? [...salida, actual] : salida;
}

function cumple(fila: Fila, columna: string, condicion: string): boolean {
  if (condicion.startsWith('not.')) return !cumple(fila, columna, condicion.slice(4));
  const punto = condicion.indexOf('.');
  const op = condicion.slice(0, punto);
  const valor = condicion.slice(punto + 1);
  const v = fila[columna] ?? null;
  if (op === 'eq') return String(v) === valor;
  if (op === 'is') return valor === 'null' ? v === null : String(v) === valor;
  if (op === 'in') return lista(valor).map((x) => x.replace(/^"|"$/g, '')).includes(String(v));
  if (op === 'gt') return String(v) > valor;
  if (op === 'ilike') return String(v).toLowerCase() === valor.replace(/\\/g, '').toLowerCase();
  throw new Error(`filtro sin soportar: ${columna}=${condicion}`);
}

function arbol(fila: Fila, expresion: string): boolean {
  const y = /^and\((.*)\)$/.exec(expresion);
  if (y) return trozos(y[1]).every((t) => arbol(fila, t));
  const punto = expresion.indexOf('.');
  return cumple(fila, expresion.slice(0, punto), expresion.slice(punto + 1));
}

/** Sustituye `fetch` y devuelve las tablas, que se leen y se escriben en vivo. Llamar ANTES de crear el cliente. */
export function montarPostgrest(tablas: Record<string, Fila[]>, rpc: Record<string, () => unknown> = {}) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://postgrest.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-prueba';
  globalThis.fetch = async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const metodo = init?.method ?? 'GET';
    const nombre = url.pathname.split('/').pop()!;
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.pathname.includes('/rpc/')) return json(rpc[nombre]?.() ?? []);

    const todas = (tablas[nombre] ??= []);
    let filas = todas;
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k) || k.includes('.')) continue;
      filas = filas.filter((f) => (k === 'or' ? trozos(v.slice(1, -1)).some((t) => arbol(f, t)) : cumple(f, k, v)));
    }
    const limite = Number(url.searchParams.get('limit') ?? 0);
    if (limite) filas = filas.slice(0, limite);

    const cuerpo = init?.body ? JSON.parse(String(init.body)) as Fila | Fila[] : null;
    if (metodo === 'POST') { todas.push(...[cuerpo!].flat()); return json([], 201); }
    if (metodo === 'PATCH') { for (const f of filas) Object.assign(f, cuerpo); return json([]); }
    const uno = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object');
    if (!uno) return json(filas);
    return filas.length === 1 ? json(filas[0]) : json({ code: 'PGRST116', details: `${filas.length} rows`, message: 'no una fila' }, 406);
  };
  return tablas;
}
