// Servidor de datos ficticios para el simulador de iOS.
//
// Los mocks de los e2e son rutas de Playwright (`page.route`) y solo existen dentro de ese navegador. El simulador
// no los ve. Este proxy reutiliza LOS MISMOS mocks (`montarReferencia`): hace de `page` falsa para que se registren,
// y luego contesta con ellos a las peticiones `/api`, `/rest/v1` y `/auth/v1` y deja pasar el resto al `next dev`.
// También inyecta en cada HTML lo que haría `page.addInitScript` (sesión ficticia, flag de la capa nueva, reloj).
//
// Uso (ver e2e/sim/LEEME.md): next dev en 3111 con NEXT_PUBLIC_SUPABASE_URL apuntando a este proxy, y
//   node servidor-ficticio.mjs   → escucha en PROXY_PORT (3200).
// Solo datos inventados; ninguna llamada llega a Supabase ni a Stripe con credenciales reales.

import http from 'node:http';
import net from 'node:net';
import { montarReferencia } from '../referencia-datos';

const PUERTO = Number(process.env.PROXY_PORT || 3200);
const DESTINO = Number(process.env.NEXT_PORT || 3111);

type Respuesta = { status?: number; contentType?: string; headers?: Record<string, string>; body?: string | Buffer; json?: unknown };
type Ruta = {
  request(): { url(): string; method(): string; postData(): string | null; postDataJSON(): unknown; headers(): Record<string, string> };
  fulfill(r: Respuesta): Promise<void>;
  continue(): Promise<void>;
  fallback(): Promise<void>;
  abort(): Promise<void>;
};
type Emparejador = string | RegExp | ((u: URL) => boolean);
type Manejador = (r: Ruta) => unknown;

const rutas: Array<{ m: Emparejador; h: Manejador }> = [];
const iniciales: string[] = [];
let horaFalsa: number | null = null;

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

// La «page» falsa: solo lo que usan las siembras.
const paginaFalsa = {
  route: async (m: Emparejador, h: Manejador) => { rutas.push({ m, h }); },
  addInitScript: async (fn: ((a: unknown) => void) | (() => void), arg?: unknown) => {
    iniciales.push(`(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)});`);
  },
  clock: { install: async (o: { time: Date }) => { horaFalsa = new Date(o.time).getTime(); } },
  context: () => ({ newCDPSession: async () => ({ send: async () => {} }) }),
};

// El reloj de Playwright arranca en `time` y sigue andando: un desfase constante sobre la hora real lo reproduce.
function relojInicial(): string {
  if (horaFalsa === null) return '';
  return `(function(){var off=${horaFalsa}-Date.now();var D=Date;function F(a,b,c,d,e,f,g){
    if(!(this instanceof F))return new D(D.now()+off).toString();
    var n=arguments.length;if(n===0)return new D(D.now()+off);
    if(n===1)return new D(a);if(n===2)return new D(a,b);if(n===3)return new D(a,b,c);if(n===4)return new D(a,b,c,d);
    if(n===5)return new D(a,b,c,d,e);if(n===6)return new D(a,b,c,d,e,f);return new D(a,b,c,d,e,f,g);}
    F.prototype=D.prototype;F.UTC=D.UTC;F.parse=D.parse;F.now=function(){return D.now()+off;};window.Date=F;})();`;
}

function leer(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((ok) => { const t: Buffer[] = []; req.on('data', (c) => t.push(c)); req.on('end', () => ok(Buffer.concat(t))); });
}

/** Busca el manejador que contesta (el último registrado gana; `fallback()` pasa al anterior). */
async function atender(url: URL, req: http.IncomingMessage, cuerpo: Buffer, res: http.ServerResponse): Promise<boolean> {
  let desde = rutas.length - 1;
  const hechas = { v: false };
  while (desde >= 0) {
    const i = desde;
    if (!encaja(rutas[i].m, url)) { desde--; continue; }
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
        const b = r.json !== undefined ? JSON.stringify(r.json) : r.body ?? '';
        if (r.json !== undefined && !cab['content-type']) cab['content-type'] = 'application/json';
        res.writeHead(r.status ?? 200, cab);
        res.end(b);
        hechas.v = true;
      },
      continue: async () => { siguiente = false; desde = -2; },
      fallback: async () => { siguiente = true; },
      abort: async () => { res.destroy(); hechas.v = true; },
    };
    await rutas[i].h(ruta);
    if (hechas.v) return true;
    if (desde === -2) return false;
    if (siguiente) { desde--; continue; }
    return hechas.v;
  }
  return false;
}

function inyectar(html: string): string {
  const bloque = `<script>${relojInicial()}${iniciales.join('\n')}</script>`;
  const i = html.search(/<head[^>]*>/i);
  if (i < 0) return bloque + html;
  const fin = html.indexOf('>', i) + 1;
  return html.slice(0, fin) + bloque + html.slice(fin);
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || `localhost:${PUERTO}`}`);
  const cuerpo = await leer(req);
  if (req.method === 'OPTIONS' && /^\/(rest|auth)\/v1\//.test(url.pathname)) {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
    return res.end();
  }
  try {
    if (/^\/(api|rest\/v1|auth\/v1)\b/.test(url.pathname) && (await atender(url, req, cuerpo, res))) return;
  } catch (e) {
    console.error('mock falló', url.pathname, e);
  }
  const cab = { ...req.headers, 'accept-encoding': 'identity' };
  const up = http.request({ host: '127.0.0.1', port: DESTINO, path: req.url, method: req.method, headers: cab }, (r) => {
    const tipo = String(r.headers['content-type'] || '');
    if (tipo.includes('text/html')) {
      const t: Buffer[] = [];
      r.on('data', (c) => t.push(c));
      r.on('end', () => {
        const h = { ...r.headers }; delete h['content-length']; delete h['content-encoding'];
        res.writeHead(r.statusCode || 200, h);
        res.end(inyectar(Buffer.concat(t).toString('utf8')));
      });
    } else {
      res.writeHead(r.statusCode || 200, r.headers);
      r.pipe(res);
    }
  });
  up.on('error', () => { res.writeHead(502); res.end('next dev no responde'); });
  up.end(cuerpo);
});

// WebSocket del HMR de Next: tubería cruda.
servidor.on('upgrade', (req, sock, head) => {
  const up = net.connect(DESTINO, '127.0.0.1', () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
    up.write(head); sock.pipe(up); up.pipe(sock);
  });
  up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy());
});

await montarReferencia(paginaFalsa as never, { relojMadrid: true });
// `montar` de la spec añade esto; el simulador lo necesita igual: la capa nueva solo en este origen de pruebas.
servidor.listen(PUERTO, '0.0.0.0', () => console.log(`proxy ficticio en :${PUERTO} → next dev :${DESTINO} (${rutas.length} rutas, hora ${horaFalsa})`));
