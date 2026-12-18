// ROOM 58 · Confirmación por correo de la aceptación del acuerdo (migración 20261218160000), contra Postgres real.
// ENSAYO TÉCNICO con datos ficticios y PROVEEDOR SIMULADO: no sale ningún correo. No hay texto, plazo ni firma aprobados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { clienteAdminLocal, crearStudioConPropietaria, sqlLocal } from '../../lib/db/rls-test-helpers.ts';
import { confirmarAceptacion, reintentarConfirmacion, MS_RESERVA_ABANDONADA } from '../../lib/dpa/confirmacion-servidor.ts';
import { proveedorSimulado } from '../../lib/dpa/confirmacion.ts';
import { barrerConfirmacionesPendientes } from '../../lib/dpa/confirmacion-reintentos.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });
const URL_PANEL = 'https://panel.invalid/configuracion/proteccion-datos';

async function aceptacion(opts: { email?: string | null; verificado?: boolean | null } = {}) {
  const f = await crearStudioConPropietaria(admin);
  const texto = `*** TEXTO DE ENSAYO SIN VALOR JURÍDICO ${randomUUID()} ***`;
  const hash = createHash('sha256').update(texto, 'utf8').digest('hex');
  let r = await admin.from('dpa_versiones').insert({ hash, version: `ENSAYO-CONF-${hash.slice(0, 8)}`, texto, subencargados: [{ proveedor: 'ficticio' }] });
  assert.equal(r.error, null, r.error?.message);
  const id = `dpa-${randomUUID()}`;
  r = await admin.from('dpa_aceptaciones').insert({
    id, studio_id: f.studioId, version_hash: hash, firmante_user_id: f.authUserId, firmante_nombre: 'Persona Ficticia', firmante_cargo: 'Administradora',
    estudio_identidad: { razonSocial: 'Estudio Ficticio SL', nif: 'B00000000', domicilio: 'Calle Inventada 1' },
    declaracion_representacion: 'Declaro (ensayo)', nivel_autenticacion: 'aal2',
    email_firmante: opts.email === undefined ? 'firmante@ensayo.invalid' : opts.email, email_verificado: opts.verificado === undefined ? true : opts.verificado,
  });
  assert.equal(r.error, null, r.error?.message);
  return { f, id, version: `ENSAYO-CONF-${hash.slice(0, 8)}` };
}
const fila = async (id: string) => (await sql<{ estado: string; intentos: number; proveedor_mensaje_id: string | null; enviada_en: Date | null; ultimo_error: string | null }[]>`
  select estado, intentos, proveedor_mensaje_id, enviada_en, ultimo_error from public.dpa_confirmaciones where aceptacion_id = ${id}`)[0];

test('con el envío apagado (por defecto) solo queda la fila PENDIENTE y no se llama a ningún proveedor', async () => {
  const { id } = await aceptacion();
  const prov = proveedorSimulado();
  const r = await confirmarAceptacion(admin, { aceptacionId: id, activa: false, proveedor: prov, urlPanel: URL_PANEL });
  assert.deepEqual([r.estado, r.enviado, prov.llamadas], ['PENDIENTE', false, 0]);
  assert.equal((await fila(id))?.estado, 'PENDIENTE');
});

test('envía una vez, identifica versión, fecha y estudio, y un reintento NO vuelve a enviar ni a llamar al proveedor', async () => {
  const { id, version } = await aceptacion();
  const prov = proveedorSimulado();
  const a = await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
  assert.deepEqual([a.estado, a.enviado, prov.llamadas, prov.enviados.length], ['ENVIADA', true, 1, 1]);
  const m = prov.enviados[0]!;
  assert.equal(m.to, 'firmante@ensayo.invalid');
  assert.ok(m.subject.includes(version) && m.text.includes('Estudio Ficticio SL') && m.text.includes(id) && /diciembre|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre/.test(m.text));
  assert.doesNotMatch(m.html + m.text, /mandato|sepa|iban|socia|clienta/i);
  assert.equal(m.idempotencyKey, `dpa-confirmacion/${id}`);

  for (let i = 0; i < 3; i++) {
    const b = await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
    assert.deepEqual([b.estado, b.enviado], ['ENVIADA', false]);
  }
  assert.equal(prov.llamadas, 1, 'tras ENVIADA, ni una llamada más al proveedor');
  const f = await fila(id);
  assert.deepEqual([f?.estado, f?.intentos, f?.proveedor_mensaje_id], ['ENVIADA', 1, 'sim-1']);
  assert.ok(f?.enviada_en);
});

test('un fallo del proveedor deja FALLIDA (la aceptación sigue válida) y el reintento envía UNA vez', async () => {
  const { id } = await aceptacion();
  const prov = proveedorSimulado({ fallarLasPrimeras: 1 });
  const a = await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
  assert.deepEqual([a.estado, a.enviado], ['FALLIDA', false]);
  assert.match((await fila(id))?.ultimo_error ?? '', /fallo simulado/);
  assert.equal((await admin.from('dpa_aceptaciones').select('id').eq('id', id)).data?.length, 1, 'la aceptación no se deshace');
  const b = await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
  assert.deepEqual([b.estado, b.enviado, prov.enviados.length], ['ENVIADA', true, 1]);
  const c = await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
  assert.equal(c.enviado, false);
  assert.equal(prov.enviados.length, 1);
  assert.equal((await fila(id))?.intentos, 2);
});

test('concurrencia: cinco peticiones a la vez envían exactamente una vez', async () => {
  const { id } = await aceptacion();
  const prov = proveedorSimulado();
  const rs = await Promise.all(Array.from({ length: 5 }, () => confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL })));
  assert.equal(rs.filter(r => r.enviado).length, 1, 'solo una gana la reserva');
  assert.equal(prov.llamadas, 1, 'el proveedor se llama una sola vez');
  assert.equal(prov.enviados.length, 1);
  assert.equal((await fila(id))?.estado, 'ENVIADA');
});

test('una reserva ENVIANDO abandonada se recupera pasado el plazo, y una reciente no se pisa', async () => {
  const { id } = await aceptacion();
  await admin.from('dpa_confirmaciones').upsert({ aceptacion_id: id, studio_id: (await admin.from('dpa_aceptaciones').select('studio_id').eq('id', id).single()).data!.studio_id });
  await sql`update public.dpa_confirmaciones set estado = 'ENVIANDO', intentos = 1, actualizada_en = now() where aceptacion_id = ${id}`;
  const prov = proveedorSimulado();
  const reciente = await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
  assert.deepEqual([reciente.estado, prov.llamadas], ['ENVIANDO', 0], 'otra petición lo tiene reservado: no se pisa');
  const tarde = await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL, ahora: new Date(Date.now() + MS_RESERVA_ABANDONADA + 60_000) });
  assert.deepEqual([tarde.estado, prov.enviados.length], ['ENVIADA', 1]);
});

test('sin correo verificado de quien aceptó no se envía: OMITIDA, y no se reintenta', async () => {
  for (const o of [{ email: null }, { verificado: false }, { verificado: null }]) {
    const { id } = await aceptacion(o);
    const prov = proveedorSimulado();
    const r = await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
    assert.deepEqual([r.estado, prov.llamadas], ['OMITIDA', 0], JSON.stringify(o));
    await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
    assert.equal(prov.llamadas, 0);
  }
});

test('la tabla es solo del servidor: la propietaria no la lee ni la escribe', async () => {
  const { f, id } = await aceptacion();
  await confirmarAceptacion(admin, { aceptacionId: id, activa: false, proveedor: proveedorSimulado(), urlPanel: URL_PANEL });
  const lee = await f.comoPropietaria.from('dpa_confirmaciones').select('*');
  assert.ok(lee.error || (lee.data ?? []).length === 0);
  const esc = await f.comoPropietaria.from('dpa_confirmaciones').update({ estado: 'ENVIADA' }).eq('aceptacion_id', id).select();
  assert.ok(esc.error || (esc.data ?? []).length === 0);
  assert.equal((await fila(id))?.estado, 'PENDIENTE');
});

test('reintento por la persona autorizada: aceptación guardada → fallo simulado → reintento → UN envío, sin crear otra aceptación', async () => {
  const { f, id } = await aceptacion();
  const prov = proveedorSimulado({ fallarLasPrimeras: 1 });
  const p = { studioId: f.studioId, activa: true, proveedor: prov, urlPanel: URL_PANEL };
  await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL }); // el envío del POST falla
  assert.equal((await fila(id))?.estado, 'FALLIDA');
  const r = await reintentarConfirmacion(admin, p);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual([r.aceptacionId, r.antes.estado, r.despues.estado, r.despues.enviado], [id, 'FALLIDA', 'ENVIADA', true]);
  assert.deepEqual([r.antes.intentos, r.despues.intentos], [1, 2]);
  for (let i = 0; i < 3; i++) { const o = await reintentarConfirmacion(admin, p); assert.ok(o.ok && !o.despues.enviado && o.despues.estado === 'ENVIADA'); }
  assert.equal(prov.enviados.length, 1, 'un único envío');
  assert.equal((await sql`select count(*)::int as n from public.dpa_aceptaciones where studio_id = ${f.studioId}`)[0]!.n, 1, 'no se vuelve a firmar');
});

test('reintento concurrente: cinco a la vez, un único envío', async () => {
  const { f, id } = await aceptacion();
  const prov = proveedorSimulado({ fallarLasPrimeras: 1 });
  await confirmarAceptacion(admin, { aceptacionId: id, activa: true, proveedor: prov, urlPanel: URL_PANEL });
  await Promise.all(Array.from({ length: 5 }, () => reintentarConfirmacion(admin, { studioId: f.studioId, activa: true, proveedor: prov, urlPanel: URL_PANEL })));
  assert.equal(prov.enviados.length, 1);
  assert.equal((await fila(id))?.estado, 'ENVIADA');
});

test('con el envío apagado el reintento no llama al proveedor ni cambia nada', async () => {
  const { f, id } = await aceptacion();
  const prov = proveedorSimulado();
  const r = await reintentarConfirmacion(admin, { studioId: f.studioId, activa: false, proveedor: prov, urlPanel: URL_PANEL });
  assert.ok(r.ok && r.despues.estado === 'PENDIENTE' && !r.despues.enviado);
  assert.deepEqual([prov.llamadas, (await fila(id))?.intentos], [0, 0]);
});

test('otro estudio no alcanza la aceptación ajena: sin aceptación propia, no hay reintento ni envío', async () => {
  const { id } = await aceptacion();
  const otro = await crearStudioConPropietaria(admin);
  const prov = proveedorSimulado();
  const r = await reintentarConfirmacion(admin, { studioId: otro.studioId, activa: true, proveedor: prov, urlPanel: URL_PANEL });
  assert.deepEqual(r, { ok: false, codigo: 'SIN_ACEPTACION' });
  assert.deepEqual([prov.llamadas, (await sql`select count(*)::int as n from public.dpa_confirmaciones where aceptacion_id = ${id}`)[0]!.n], [0, 0]);
});

test('barrido automático: apagado no hace nada; encendido reintenta con espera creciente, sin duplicar y con tope', async () => {
  const a = await aceptacion(), b = await aceptacion();
  const ids = [a.id, b.id];
  for (const x of [a, b]) await confirmarAceptacion(admin, { aceptacionId: x.id, activa: false, proveedor: proveedorSimulado(), urlPanel: URL_PANEL });
  const prov = proveedorSimulado({ fallarLasPrimeras: 1 });
  const ahora = new Date();
  // Apagado: ni una llamada.
  const off = await barrerConfirmacionesPendientes(admin, { activa: false, proveedor: prov, urlPanel: URL_PANEL, ahora, ids });
  assert.deepEqual([off.activa, off.intentadas, prov.llamadas], [false, 0, 0]);
  // Encendido: la primera falla (FALLIDA), la segunda sale.
  const on = await barrerConfirmacionesPendientes(admin, { activa: true, proveedor: prov, urlPanel: URL_PANEL, ahora, ids });
  assert.deepEqual([on.intentadas, on.enviadas, on.fallidas], [2, 1, 1]);
  const estados = [(await fila(a.id))!.estado, (await fila(b.id))!.estado].sort();
  assert.deepEqual(estados, ['ENVIADA', 'FALLIDA']);
  const fallida = (await fila(a.id))!.estado === 'FALLIDA' ? a.id : b.id;
  // Justo después: la fallida aún está dentro de su espera (5 min) y la enviada no se vuelve a tocar.
  const pronto = await barrerConfirmacionesPendientes(admin, { activa: true, proveedor: prov, urlPanel: URL_PANEL, ahora: new Date(ahora.getTime() + 60_000), ids });
  assert.deepEqual([pronto.intentadas, prov.llamadas], [0, 2]);
  // Pasada la espera: sale, y nunca se envían dos correos por aceptación.
  const luego = await barrerConfirmacionesPendientes(admin, { activa: true, proveedor: prov, urlPanel: URL_PANEL, ahora: new Date(ahora.getTime() + 6 * 60_000), ids });
  assert.deepEqual([luego.intentadas, luego.enviadas], [1, 1]);
  assert.equal((await fila(fallida))!.estado, 'ENVIADA');
  assert.equal(prov.enviados.length, 2);
  assert.equal(new Set(prov.enviados.map(m => m.idempotencyKey)).size, 2);
  // Tope: una FALLIDA con 5 intentos queda como agotada y no se reintenta sola.
  const c = await aceptacion();
  await confirmarAceptacion(admin, { aceptacionId: c.id, activa: false, proveedor: proveedorSimulado(), urlPanel: URL_PANEL });
  await sql`update public.dpa_confirmaciones set estado = 'FALLIDA', intentos = 5, actualizada_en = now() - interval '2 days' where aceptacion_id = ${c.id}`;
  const prov2 = proveedorSimulado();
  const agotada = await barrerConfirmacionesPendientes(admin, { activa: true, proveedor: prov2, urlPanel: URL_PANEL, ahora: new Date(), ids: [c.id] });
  assert.deepEqual([agotada.agotadas, agotada.intentadas, prov2.llamadas], [1, 0, 0]);
});
