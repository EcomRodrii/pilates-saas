// Núcleo del proxy de datos ficticios (sin Playwright, para poder probarlo con `node --test`).
//
// Aislamiento (lo que garantiza, y lo que prueba `proxy.test.ts`):
//   · Las rutas de backend (`/api`, `/rest`, `/auth`) SOLO las contesta un mock explícito. Si no hay mock, o el mock falla,
//     o pide `continue()`, la respuesta es 501/500 y la petición NO se reenvía a Next.
//   · A Next solo llegan GET/HEAD de páginas de la app y de sus estáticos (lista cerrada). Nada de POST, acciones de
//     servidor ni rutas desconocidas.
//   · Con `permitidos`, el socket de cualquier otra IP se cierra antes de leer una sola petición.
import http from 'node:http';
import net from 'node:net';

type Respuesta = { status?: number; contentType?: string; headers?: Record<string, string>; body?: string | Buffer; json?: unknown };
export type Ruta = {
  request(): { url(): string; method(): string; postData(): string | null; postDataJSON(): unknown; headers(): Record<string, string> };
  fulfill(r: Respuesta): Promise<void>;
  continue(): Promise<void>;
  fallback(): Promise<void>;
  abort(): Promise<void>;
};
export type Emparejador = string | RegExp | ((u: URL) => boolean);
export type Manejador = (r: Ruta) => unknown;
export interface RutaRegistrada { m: Emparejador; h: Manejador }

/** La «page» falsa: solo lo que usan las siembras (`route`, `addInitScript`, `clock.install`). */
export function crearPaginaFalsa() {
  const estado = { rutas: [] as RutaRegistrada[], iniciales: [] as string[], hora: null as number | null };
  const pagina = {
    route: async (m: Emparejador, h: Manejador) => { estado.rutas.push({ m, h }); },
    addInitScript: async (fn: ((a: unknown) => void) | (() => void), arg?: unknown) => {
      estado.iniciales.push(`(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)});`);
    },
    clock: { install: async (o: { time: Date }) => { estado.hora = new Date(o.time).getTime(); } },
    context: () => ({ newCDPSession: async () => ({ send: async () => {} }) }),
  };
  return { pagina, estado };
}

/** Backend: nunca se reenvía. */
export const esBackend = (ruta: string) => /^\/(api|rest|auth)(\/|$)/.test(ruta);
/** Lo único que puede llegar a Next: páginas de la app, estáticos y el icono de estudio. */
const PERMITIDAS = /^\/(_next\/|app(\/|$)|portal\/|reservar\/|soporte(\/|$)|icono-estudio(\/|$)|favicon)/;
const esEstatico = (ruta: string) => /\.[a-z0-9]{2,5}$/i.test(ruta);
export const puedeLlegarANext = (metodo: string, ruta: string) =>
  (metodo === 'GET' || metodo === 'HEAD') && !esBackend(ruta) && (PERMITIDAS.test(ruta) || esEstatico(ruta));

function globARegExp(g: string): RegExp {
  let s = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') { if (g[i + 1] === '*') { s += '.*'; i++; } else s += '[^/]*'; }
    else if (c === '?') s += '.';
    else s += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${s}$`);
}
function encaja(m: Emparejador, url: URL): boolean {
  if (typeof m === 'string') return globARegExp(m).test(url.href);
  if (m instanceof RegExp) return m.test(url.href);
  return m(url);
}

function leer(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((ok) => { const t: Buffer[] = []; req.on('data', (c) => t.push(c)); req.on('end', () => ok(Buffer.concat(t))); });
}

const rechazar = (res: http.ServerResponse, status: number, motivo: string) => {
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify({ error: motivo }));
};

type Resultado = 'contestada' | 'sin-mock' | 'fallo';

/** Busca el mock que contesta (el último registrado gana; `fallback()` pasa al anterior). Nunca reenvía. */
async function atender(rutas: RutaRegistrada[], url: URL, req: http.IncomingMessage, cuerpo: Buffer, res: http.ServerResponse): Promise<Resultado> {
  for (let i = rutas.length - 1; i >= 0; i--) {
    if (!encaja(rutas[i].m, url)) continue;
    let hecho = false;
    let siguiente = false;
    const ruta: Ruta = {
      request: () => ({
        url: () => url.href,
        method: () => req.method || 'GET',
        postData: () => (cuerpo.length ? cuerpo.toString() : null),
        postDataJSON: () => (cuerpo.length ? JSON.parse(cuerpo.toString()) : null),
        headers: () => req.headers as Record<string, string>,
      }),
      fulfill: async (r) => {
        const cab: Record<string, string> = { 'access-control-allow-origin': '*', ...(r.headers || {}) };
        if (r.contentType) cab['content-type'] = r.contentType;
        if (r.json !== undefined && !cab['content-type']) cab['content-type'] = 'application/json';
        res.writeHead(r.status ?? 200, cab);
        res.end(r.json !== undefined ? JSON.stringify(r.json) : r.body ?? '');
        hecho = true;
      },
      continue: async () => { /* «seguir hacia el backend real»: aquí no existe */ },
      fallback: async () => { siguiente = true; },
      abort: async () => { res.destroy(); hecho = true; },
    };
    try { await rutas[i].h(ruta); } catch (e) { console.error('mock falló', url.pathname, e); return 'fallo'; }
    if (hecho) return 'contestada';
    if (!siguiente) return 'sin-mock'; // `continue()` o un mock que no contestó
  }
  return 'sin-mock';
}

function relojInicial(hora: number | null): string {
  if (hora === null) return '';
  return `(function(){var off=${hora}-Date.now();var D=Date;function F(a,b,c,d,e,f,g){
    if(!(this instanceof F))return new D(D.now()+off).toString();
    var n=arguments.length;if(n===0)return new D(D.now()+off);
    if(n===1)return new D(a);if(n===2)return new D(a,b);if(n===3)return new D(a,b,c);if(n===4)return new D(a,b,c,d);
    if(n===5)return new D(a,b,c,d,e);if(n===6)return new D(a,b,c,d,e,f);return new D(a,b,c,d,e,f,g);}
    F.prototype=D.prototype;F.UTC=D.UTC;F.parse=D.parse;F.now=function(){return D.now()+off;};window.Date=F;})();`;
}

export interface OpcionesProxy {
  destinoPuerto: number;
  estado: { rutas: RutaRegistrada[]; iniciales: string[]; hora: number | null };
  /** IPs que pueden conectar. `null` = sin filtro (el proxy solo debe escuchar en loopback). */
  permitidos?: string[] | null;
}

const normalizar = (ip: string | undefined) => (ip ?? '').replace(/^::ffff:/, '');

export function crearProxy({ destinoPuerto, estado, permitidos = null }: OpcionesProxy): http.Server {
  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const metodo = req.method || 'GET';
    const cuerpo = await leer(req);

    if (esBackend(url.pathname)) {
      if (metodo === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
        return void res.end();
      }
      const r = await atender(estado.rutas, url, req, cuerpo, res);
      if (r === 'contestada') return;
      console.warn(`SIN MOCK → rechazada: ${metodo} ${url.pathname}`);
      return rechazar(res, r === 'fallo' ? 500 : 501, `Sin mock explícito para ${url.pathname}: no se reenvía al backend.`);
    }
    if (!puedeLlegarANext(metodo, url.pathname)) return rechazar(res, metodo === 'GET' || metodo === 'HEAD' ? 404 : 405, 'No permitido por el proxy de pruebas.');

    const up = http.request({ host: '127.0.0.1', port: destinoPuerto, path: req.url, method: metodo, headers: { ...req.headers, 'accept-encoding': 'identity' } }, (r) => {
      if (String(r.headers['content-type'] || '').includes('text/html')) {
        const t: Buffer[] = [];
        r.on('data', (c) => t.push(c));
        r.on('end', () => {
          const h = { ...r.headers }; delete h['content-length']; delete h['content-encoding'];
          res.writeHead(r.statusCode || 200, h);
          const html = Buffer.concat(t).toString('utf8');
          const bloque = `<script>${relojInicial(estado.hora)}${estado.iniciales.join('\n')}</script>`;
          const i = html.search(/<head[^>]*>/i);
          res.end(i < 0 ? bloque + html : html.slice(0, html.indexOf('>', i) + 1) + bloque + html.slice(html.indexOf('>', i) + 1));
        });
      } else { res.writeHead(r.statusCode || 200, r.headers); r.pipe(res); }
    });
    up.on('error', () => rechazar(res, 502, 'next dev no responde'));
    up.end();
  });

  // Solo el WebSocket del HMR de Next; cualquier otro `upgrade` se corta.
  servidor.on('upgrade', (req, sock, head) => {
    if (!(req.url || '').startsWith('/_next/webpack-hmr')) { sock.destroy(); return; }
    const up = net.connect(destinoPuerto, '127.0.0.1', () => {
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
      up.write(head); sock.pipe(up); up.pipe(sock);
    });
    up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy());
  });

  if (permitidos) {
    const ok = new Set(permitidos.map(normalizar));
    servidor.on('connection', (s) => { if (!ok.has(normalizar(s.remoteAddress))) s.destroy(); });
  }
  return servidor;
}
