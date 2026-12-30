// La constancia de envíos de valoración contra el `webhook_events` DE VERDAD (lib/valoraciones/marcador-envio.ts). Lo que
// no puede probar el almacén en memoria de lib/valoraciones/corte-envio.test.ts: que las columnas y sus valores por
// defecto existen, que el UPDATE condicional aguanta concurrencia real, el LIKE de la supresión y quién puede leerla.
// Solo datos ficticios en la BD local desechable de CI. No envía nada.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, clienteAnonLocal, sqlLocal } from '../../lib/db/rls-test-helpers.ts';
import { abrirEnvio, anotarEnvio, cerrarNoEnviada, claveEnvio, enviosPorConciliar, leerEnvio, purgarEnviosDeSocias, resolverEnvio } from '../../lib/valoraciones/marcador-envio.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
const marca = `cons${process.pid}x${Date.now()}`;
const clave = (n: string | number, socia = marca) => claveEnvio(`${marca}-${n}`, socia);
after(async () => {
  await sql`delete from public.webhook_events where id like ${`valoracion:${marca}%`}`;
  await sql.end();
});
const fila = async (id: string) => (await sql`select tipo, estado, recibido_en, reclamado_en from public.webhook_events where id = ${id}`)[0];

test('estructura: se inserta con los valores por defecto reales y anon no la ve', async () => {
  await abrirEnvio(admin, clave('a'));
  const f = await fila(clave('a'));
  assert.deepEqual([f.tipo, f.estado], ['valoracion-sin-confirmar', 'fallido']);
  assert.ok(f.recibido_en && f.reclamado_en);
  const anon = await clienteAnonLocal().from('webhook_events').select('id').eq('id', clave('a'));
  assert.ok(anon.error || anon.data?.length === 0);
});

test('posesión real: de 20 que abren a la vez, una marca; y solo vale si nadie se ha sumado', async () => {
  const k = clave('posesion');
  const abiertas = await Promise.all(Array.from({ length: 20 }, () => abrirEnvio(admin, k)));
  const marcas = abiertas.map(a => a.marca).filter((m): m is string => !!m);
  assert.equal(marcas.length, 1);
  assert.equal(await cerrarNoEnviada(admin, k, marcas[0]), false);
  // Sin nadie más, la marca devuelta por Postgres (con microsegundos) sí casa.
  const sola = clave('sola');
  const { marca } = await abrirEnvio(admin, sola);
  assert.equal(await cerrarNoEnviada(admin, sola, marca!), true);
  assert.ok((await abrirEnvio(admin, sola)).marca, 'reabierta: nueva posesión');
});

test('carrera real: confirmaciones, rechazos y dudas a la vez; una confirmación nunca se pierde', async () => {
  const k = clave('carrera');
  const { marca } = await abrirEnvio(admin, k);
  await Promise.all(Array.from({ length: 20 }, (_, i) =>
    i % 2 ? anotarEnvio(admin, k, 'valoracion-enviada') : i % 4 ? cerrarNoEnviada(admin, k, marca!) : anotarEnvio(admin, k, 'valoracion-por-conciliar')));
  assert.equal(await leerEnvio(admin, k), 'valoracion-enviada');
  assert.deepEqual(await abrirEnvio(admin, k), { tipo: 'valoracion-enviada', marca: null });
});

test('resolución manual: una sola de 10 simultáneas, y el worker atrasado no la pisa', async () => {
  const k = clave('manual');
  await anotarEnvio(admin, k, 'valoracion-por-conciliar');
  const hechas = await Promise.all(Array.from({ length: 10 }, () => resolverEnvio(admin, k, 'no_enviado')));
  assert.equal(hechas.filter(Boolean).length, 1);
  assert.equal(await anotarEnvio(admin, k, 'valoracion-enviada'), 'valoracion-resuelta-no-enviada');
  assert.deepEqual([(await fila(k)).estado], ['completado']);
});

test('más de 500 abiertas: la lista las trae todas', async () => {
  await sql`insert into public.webhook_events (id, tipo, estado)
    select 'valoracion:' || ${marca} || '-p' || g || ':' || ${marca}, 'valoracion-por-conciliar', 'fallido' from generate_series(1, 1201) g`;
  const mias = (await enviosPorConciliar(admin)).filter(f => f.clave.startsWith(`valoracion:${marca}-p`));
  assert.equal(new Set(mias.map(f => f.clave)).size, 1201);
});

test('supresión: borra las filas de esa clienta y deja la de otra con un id parecido', async () => {
  const otra = `${marca}0`;
  await abrirEnvio(admin, clave('s', `${marca}_a`));
  await abrirEnvio(admin, clave('s', `${marca}xa`));
  await abrirEnvio(admin, clave('s', otra));
  await purgarEnviosDeSocias(admin, [`${marca}_a`]);
  assert.equal(await leerEnvio(admin, clave('s', `${marca}_a`)), null);
  assert.equal(await leerEnvio(admin, clave('s', `${marca}xa`)), 'valoracion-sin-confirmar');
  assert.equal(await leerEnvio(admin, clave('s', otra)), 'valoracion-sin-confirmar');
});
