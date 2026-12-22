// `node --experimental-strip-types --test e2e/sim/proxy.test.ts`
// Demuestra el aislamiento: una ruta de backend sin mock explícito NUNCA llega al backend (aquí, un servidor espía).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { crearPaginaFalsa, crearProxy } from './proxy.ts';

async function escuchar(s: http.Server): Promise<number> {
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return (s.address() as AddressInfo).port;
}

async function montar(permitidos: string[] | null = null) {
  const visto: string[] = [];
  const backend = http.createServer((req, res) => { visto.push(`${req.method} ${req.url}`); res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><head></head><body>next</body></html>'); });
  const puertoBackend = await escuchar(backend);
  const { pagina, estado } = crearPaginaFalsa();
  await pagina.route('**/api/ficticio', (r: any) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await pagina.route('**/api/roto', () => { throw new Error('mock roto'); });
  await pagina.route('**/api/sigue', (r: any) => r.continue());
  const proxy = crearProxy({ destinoPuerto: puertoBackend, estado, permitidos });
  const puerto = await escuchar(proxy);
  const cerrar = async () => { proxy.closeAllConnections(); backend.closeAllConnections(); proxy.close(); backend.close(); };
  return { base: `http://127.0.0.1:${puerto}`, visto, cerrar };
}

test('una ruta de backend sin mock no llega al backend', async () => {
  const t = await montar();
  try {
    const casos: Array<[string, string, number]> = [
      ['GET', '/api/ficticio', 200],            // con mock: contesta el mock
      ['GET', '/api/sin-mock', 501],
      ['POST', '/api/public/reserva', 501],
      ['GET', '/rest/v1/socios', 501],
      ['POST', '/auth/v1/token', 501],
      ['GET', '/auth/callback', 501],
      ['GET', '/api/roto', 500],                // el mock lanza: tampoco se reenvía
      ['GET', '/api/sigue', 501],               // `continue()` = «al backend real»: aquí no existe
      ['POST', '/app/inicio', 405],             // acciones de servidor de Next
      ['GET', '/ruta-desconocida', 404],
      ['GET', '/admin/panel', 404],
    ];
    for (const [metodo, ruta, esperado] of casos) {
      const r = await fetch(t.base + ruta, { method: metodo, ...(metodo === 'POST' ? { body: '{}', headers: { 'content-type': 'application/json' } } : {}) });
      assert.equal(r.status, esperado, `${metodo} ${ruta}`);
    }
    assert.deepEqual(t.visto, [], 'ninguna de esas peticiones debía llegar a Next');
  } finally { await t.cerrar(); }
});

test('control: una página de la app sí llega a Next (la prueba no es vacía)', async () => {
  const t = await montar();
  try {
    const r = await fetch(`${t.base}/app/inicio`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<script>/, 'se inyecta el script de sesión ficticia');
    assert.deepEqual(t.visto, ['GET /app/inicio']);
  } finally { await t.cerrar(); }
});

test('con filtro de dispositivo, otra IP no consigue ni conectar', async () => {
  const t = await montar(['203.0.113.9']); // un iPhone que no es quien conecta (aquí, 127.0.0.1)
  try {
    await assert.rejects(fetch(`${t.base}/api/ficticio`));
    await assert.rejects(fetch(`${t.base}/app/inicio`));
    assert.deepEqual(t.visto, []);
  } finally { await t.cerrar(); }
});

test('con filtro de dispositivo, la IP autorizada sí entra', async () => {
  const t = await montar(['127.0.0.1']);
  try {
    assert.equal((await fetch(`${t.base}/api/ficticio`)).status, 200);
  } finally { await t.cerrar(); }
});
