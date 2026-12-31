// Se carga antes que la app (NODE_OPTIONS=--import). El servidor solo puede hablar con esta máquina: cualquier otro
// nombre se corta y se apunta en $CORTADO. Con SIMULADOR_PUERTO, lo que va a api.stripe.com acaba en el simulador; sin
// él (Stripe TEST), api.stripe.com es la única salida permitida.
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';

const PUERTO = process.env.SIMULADOR_PUERTO;
const permitidos = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0', ...(PUERTO ? [] : ['api.stripe.com'])]);

const buscar = dns.lookup;
dns.lookup = function lookup(nombre, opciones, cb) {
  if (permitidos.has(nombre)) return buscar.apply(this, arguments);
  if (process.env.CORTADO) fs.appendFileSync(process.env.CORTADO, `${nombre}\n`);
  const fin = typeof opciones === 'function' ? opciones : cb;
  process.nextTick(() => fin(Object.assign(new Error(`red cortada: ${nombre}`), { code: 'ENOTFOUND' })));
};

if (PUERTO) {
  const pedir = https.request;
  https.request = function request(opciones, ...resto) {
    if (opciones?.host !== 'api.stripe.com') return pedir.call(this, opciones, ...resto);
    const { method, path, headers } = opciones;
    const req = http.request({ host: '127.0.0.1', port: PUERTO, method, path, headers }, ...resto);
    // El SDK de Stripe escribe el cuerpo al terminar el saludo TLS, que aquí no existe.
    req.once('socket', (s) => { if (s.connecting) s.once('connect', () => s.emit('secureConnect')); });
    return req;
  };
}
syncBuiltinESMExports();
